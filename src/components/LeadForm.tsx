import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FileDown, Mail, MessageCircle, Share2 } from 'lucide-react';
import {
  REAL_ACCOUNT_CONTACT,
  STEPS,
  type StepField,
} from '../data/questionnaire.ts';
import { createLeadInFirestore, type LeadSubmissionPayload } from '../lib/leadsFirestore.ts';
import { buildLeadReportPdf, type GeneratedLeadPdf } from '../lib/pdfReport.ts';

const EMAIL_REGEX = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const PHONE_REGEX = /^\+?[\d\s()-]{9,20}$/;

function generateReferenceId(): string {
  return (
    'RA-' +
    Date.now().toString(36).toUpperCase() +
    '-' +
    Math.random().toString(36).slice(2, 6).padEnd(4, '0').toUpperCase()
  );
}

export const LeadForm: React.FC = () => {
  const [currentStep, setCurrentStep] = useState(0);
  const [maxVisited, setMaxVisited] = useState(0);
  const [values, setValues] = useState<Record<string, string | string[]>>({});
  const [consentimento, setConsentimento] = useState(false);
  const [website, setWebsite] = useState(''); // campo-armadilha anti-spam
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedLeadPdf | null>(null);
  const [canSharePdf, setCanSharePdf] = useState(false);
  const [publicContact, setPublicContact] = useState({
    email: REAL_ACCOUNT_CONTACT.email as string,
    whatsapp: REAL_ACCOUNT_CONTACT.whatsapp as string,
    whatsappDisplay: REAL_ACCOUNT_CONTACT.whatsappDisplay as string,
  });

  const submissionIdRef = useRef<string>(generateReferenceId());
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const doneHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/config/public')
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : null;
      })
      .then((data) => {
        if (!active || !data?.ok) return;
        setPublicContact({
          email: data.email || REAL_ACCOUNT_CONTACT.email,
          whatsapp: data.whatsapp || REAL_ACCOUNT_CONTACT.whatsapp,
          whatsappDisplay: data.whatsappDisplay || REAL_ACCOUNT_CONTACT.whatsappDisplay,
        });
      })
      .catch(() => {
        // Mantém os contactos predefinidos
      });
    return () => {
      active = false;
    };
  }, []);

  const getFieldValueString = (name: string): string => {
    const raw = values[name];
    if (Array.isArray(raw)) return raw.join(', ');
    return (raw ?? '').trim();
  };

  const isFieldVisible = (name: string): boolean => {
    if (name === 'software') {
      return getFieldValueString('tem_software') === 'Sim';
    }
    if (name === 'bancos') {
      const numContas = getFieldValueString('num_contas');
      return numContas !== '' && numContas !== 'Nenhuma';
    }
    return true;
  };

  const setTextValue = (name: string, val: string) => {
    setValues((prev) => {
      const next = { ...prev, [name]: val };
      if (name === 'tem_software' && val !== 'Sim') {
        next.software = '';
      }
      if (name === 'num_contas' && (val === '' || val === 'Nenhuma')) {
        next.bancos = [];
      }
      return next;
    });
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const copy = { ...prev };
      delete copy[name];
      return copy;
    });
  };

  const toggleManyValue = (name: string, option: string) => {
    setValues((prev) => {
      const current = Array.isArray(prev[name]) ? prev[name] : [];
      const exists = current.includes(option);
      const updated = exists ? current.filter((item) => item !== option) : [...current, option];
      return { ...prev, [name]: updated };
    });
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const copy = { ...prev };
      delete copy[name];
      return copy;
    });
  };

  const validateStep = (stepIndex: number): boolean => {
    const step = STEPS[stepIndex];
    const stepErrors: Record<string, string> = {};
    let firstInvalidField: string | null = null;

    const markError = (fieldName: string, message: string) => {
      if (message) {
        stepErrors[fieldName] = message;
        if (!firstInvalidField) firstInvalidField = fieldName;
      }
    };

    for (const field of step.f) {
      if (!isFieldVisible(field.n)) continue;
      const v = getFieldValueString(field.n);
      let msg = '';

      if (field.k === 'number') {
        const inputEl = formRef.current?.querySelector<HTMLInputElement>(`[name="${field.n}"]`);
        if (inputEl?.validity.badInput) {
          msg = 'Escreva apenas algarismos.';
        } else if (v && (!/^\d+(\.\d+)?$/.test(v) || Number(v) < 0)) {
          msg = 'O valor não pode ser negativo.';
        }
      }

      if (!msg && !field.o && !v) {
        msg = 'Preencha este campo.';
      } else if (!msg && v && field.k === 'email' && !EMAIL_REGEX.test(v)) {
        msg = 'Escreva um email válido.';
      } else if (!msg && v && field.k === 'tel' && !PHONE_REGEX.test(v)) {
        msg = 'Escreva um número válido (mínimo 9 algarismos).';
      }

      markError(field.n, msg);
    }

    if (step.f.some((f) => f.n === 'salario_max')) {
      const minVal = getFieldValueString('salario_min');
      const maxVal = getFieldValueString('salario_max');
      if (minVal && maxVal && Number(minVal) > Number(maxVal)) {
        markError('salario_max', 'O máximo deve ser igual ou superior ao mínimo.');
      }
    }

    if (stepIndex === STEPS.length - 1 && !consentimento) {
      markError('consentimento', 'É necessário autorizar para enviar.');
    }

    setErrors((prev) => {
      const cleaned = { ...prev };
      for (const f of step.f) delete cleaned[f.n];
      if (stepIndex === STEPS.length - 1) delete cleaned.consentimento;
      return { ...cleaned, ...stepErrors };
    });

    if (firstInvalidField) {
      const box = formRef.current?.querySelector<HTMLElement>(`[data-name="${firstInvalidField}"]`);
      if (box) {
        box.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const focusable = box.querySelector<HTMLElement>('input, select, textarea');
        focusable?.focus({ preventScroll: true });
      }
      return false;
    }

    return true;
  };

  const goToStep = (index: number, moveFocus = true) => {
    setCurrentStep(index);
    setMaxVisited((prev) => Math.max(prev, index));
    setSendError('');
    if (moveFocus) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      requestAnimationFrame(() => {
        stepHeadingRef.current?.focus({ preventScroll: true });
      });
    }
  };

  const handleStepJump = (targetIndex: number) => {
    if (targetIndex === currentStep || targetIndex > maxVisited || submittedRef) return;
    if (targetIndex < currentStep) {
      goToStep(targetIndex, true);
      return;
    }
    for (let k = currentStep; k < targetIndex; k++) {
      if (!validateStep(k)) {
        goToStep(k, false);
        return;
      }
    }
    goToStep(targetIndex, true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || !validateStep(currentStep)) return;

    if (currentStep < STEPS.length - 1) {
      goToStep(currentStep + 1, true);
      return;
    }

    for (let i = 0; i < STEPS.length - 1; i++) {
      if (!validateStep(i)) {
        goToStep(i, false);
        return;
      }
    }

    const payload = {
      id: submissionIdRef.current,
      consentimento: 'Sim',
    } as LeadSubmissionPayload;
    for (const step of STEPS) {
      for (const field of step.f) {
        (payload as unknown as Record<string, string>)[field.n] = isFieldVisible(field.n)
          ? getFieldValueString(field.n)
          : '';
      }
    }

    // Campo-armadilha anti-spam: responde sucesso silencioso a robôs
    if (website.trim()) {
      setSubmittedRef(submissionIdRef.current);
      requestAnimationFrame(() => {
        doneHeadingRef.current?.focus({ preventScroll: true });
      });
      return;
    }

    setSending(true);
    setSendError('');

    try {
      const savedRef = await createLeadInFirestore(payload);
      const finalRef = savedRef || submissionIdRef.current;

      // Gera e descarrega automaticamente o relatório em PDF
      try {
        const pdf = buildLeadReportPdf(finalRef, values, isFieldVisible);
        setGeneratedPdf(pdf);
        pdf.download();

        if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
          const pdfFile = new File([pdf.blob], pdf.filename, { type: 'application/pdf' });
          setCanSharePdf(Boolean(navigator.canShare({ files: [pdfFile] })));
        }
      } catch {
        // Não bloqueia a confirmação caso o navegador restrinja o download automático
      }

      // Notificação opcional pelo servidor (apenas se webhook/SMTP estiverem activos; não bloqueia o envio)
      void fetch('/api/notify-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, website: '' }),
      }).catch(() => null);

      setSubmittedRef(finalRef);
      requestAnimationFrame(() => {
        doneHeadingRef.current?.focus({ preventScroll: true });
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message.toLowerCase() : '';
      const isNetworkIssue =
        !navigator.onLine ||
        rawMsg.includes('offline') ||
        rawMsg.includes('network') ||
        rawMsg.includes('unavailable') ||
        rawMsg.includes('timeout');

      setSendError(
        isNetworkIssue
          ? 'Não foi possível confirmar o envio. Verifique a ligação à Internet e tente novamente. As suas respostas continuam nesta página.'
          : 'Não foi possível guardar o seu pedido neste momento. Tente novamente dentro de instantes ou contacte-nos directamente por WhatsApp.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleCopyRef = async () => {
    if (!submittedRef) return;
    try {
      await navigator.clipboard.writeText(submittedRef);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2200);
    } catch {
      // Sem permissão de clipboard
    }
  };

  const handleDownloadPdf = () => {
    if (generatedPdf) {
      generatedPdf.download();
      return;
    }
    if (!submittedRef) return;
    const pdf = buildLeadReportPdf(submittedRef, values, isFieldVisible);
    setGeneratedPdf(pdf);
    pdf.download();
  };

  const handleSharePdf = async () => {
    if (!submittedRef) return;
    const pdf = generatedPdf || buildLeadReportPdf(submittedRef, values, isFieldVisible);
    if (!generatedPdf) setGeneratedPdf(pdf);
    const pdfFile = new File([pdf.blob], pdf.filename, { type: 'application/pdf' });
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: `Relatório Real Account (${submittedRef})`,
          text: `Olá, Real Account. Sou ${getFieldValueString('nome')}, da empresa ${getFieldValueString('empresa')}. Segue o relatório PDF (ref. ${submittedRef}).`,
          files: [pdfFile],
        });
      }
    } catch {
      // Utilizador cancelou a partilha
    }
  };

  const progressPct = Math.round(((currentStep + 1) / STEPS.length) * 100);
  const stepData = STEPS[currentStep];

  const groupedRows = useMemo(() => {
    const groups: Array<{ index: number; title: string; fields: StepField[] }> = [];
    let currentPair: StepField[] = [];

    const flushPair = () => {
      if (currentPair.length) {
        groups.push({ index: groups.length, title: 'pair', fields: currentPair });
        currentPair = [];
      }
    };

    for (const field of stepData.f) {
      if (!isFieldVisible(field.n)) continue;
      if (field.half) {
        currentPair.push(field);
      } else {
        flushPair();
        groups.push({ index: groups.length, title: 'single', fields: [field] });
      }
    }
    flushPair();
    return groups;
  }, [currentStep, values]);

  // Mensagem de WhatsApp e Email não levam dados financeiros nem salariais
  const whatsappHref = useMemo(() => {
    const refPart = submittedRef ? ` (ref. ${submittedRef})` : '';
    const msg = `Olá, Real Account. Sou ${getFieldValueString('nome')}, da empresa ${getFieldValueString('empresa')}. Preenchi o formulário${refPart} e envio em anexo o relatório PDF.`;
    return `https://wa.me/${publicContact.whatsapp}?text=${encodeURIComponent(msg)}`;
  }, [submittedRef, values, publicContact.whatsapp]);

  const directWhatsappHref = useMemo(() => {
    const msg = 'Olá, Real Account. Gostaria de falar convosco.';
    return `https://wa.me/${publicContact.whatsapp}?text=${encodeURIComponent(msg)}`;
  }, [publicContact.whatsapp]);

  const emailHref = useMemo(() => {
    const refPart = submittedRef ? ` (${submittedRef})` : '';
    const subject = `Contacto pós-questionário: ${getFieldValueString('empresa')}${refPart}`;
    const body = `Olá, Real Account.\n\nSou ${getFieldValueString('nome')}, da empresa ${getFieldValueString('empresa')}, e acabei de preencher o questionário inicial${refPart}.`;
    return `mailto:${publicContact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }, [submittedRef, values, publicContact.email]);

  const renderField = (field: StepField) => {
    const err = errors[field.n];
    const isGroup = field.k === 'one' || field.k === 'many';
    const compact = field.n === 'num_contas' || field.n === 'tem_software';
    const hasKzSuffix = field.n === 'salario_min' || field.n === 'salario_max';

    if (isGroup) {
      const selectedList = Array.isArray(values[field.n]) ? (values[field.n] as string[]) : [];
      const selectedSingle = typeof values[field.n] === 'string' ? (values[field.n] as string) : '';

      return (
        <fieldset
          key={field.n}
          data-name={field.n}
          className={`mb-5 border-0 ${err ? 'bad' : ''}`}
        >
          <legend className="mb-2 block text-[0.93rem] font-bold leading-snug text-[#0b1f3a]">
            {field.l}
            {field.o ? (
              <span className="ml-1.5 text-[0.83rem] font-medium text-[#516278]">(opcional)</span>
            ) : (
              <span className="ml-1 font-extrabold text-[#0b7a5c]" aria-hidden="true">
                *
              </span>
            )}
          </legend>

          {field.k === 'many' && (
            <span className="-mt-0.5 mb-2.5 block text-[0.82rem] text-[#516278]">
              Pode seleccionar várias opções.
            </span>
          )}

          <div
            className={`grid gap-2.5 ${
              compact
                ? 'grid-cols-[repeat(auto-fill,minmax(120px,1fr))]'
                : 'grid-cols-[repeat(auto-fill,minmax(160px,1fr))]'
            }`}
          >
            {field.v?.map((option) => {
              const checked =
                field.k === 'one' ? selectedSingle === option : selectedList.includes(option);
              return (
                <label key={option} className="relative block cursor-pointer">
                  <input
                    type={field.k === 'one' ? 'radio' : 'checkbox'}
                    name={field.n}
                    value={option}
                    checked={checked}
                    aria-invalid={err ? 'true' : undefined}
                    onChange={() => {
                      if (field.k === 'one') setTextValue(field.n, option);
                      else toggleManyValue(field.n, option);
                    }}
                    className="peer sr-only"
                  />
                  <span
                    className={`flex min-h-[46px] select-none items-center gap-2.5 rounded-xl border-[1.5px] px-3.5 py-2.5 text-[0.92rem] leading-tight transition-all duration-150 peer-focus-visible:border-[#0f9d76] peer-focus-visible:ring-[3.5px] peer-focus-visible:ring-[#0f9d76]/25 ${
                      checked
                        ? 'border-[#0b7a5c] bg-[#e8f7f2] font-bold text-[#0b1f3a]'
                        : err
                        ? 'border-[#b82d24] bg-white font-medium text-[#0b1f3a]'
                        : 'border-[#d9e2ee] bg-white font-medium text-[#0b1f3a] hover:border-[#0f9d76] hover:bg-[#f8fafd]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`grid h-[18px] w-[18px] flex-none place-items-center border-[1.5px] transition-colors ${
                        field.k === 'one' ? 'rounded-full' : 'rounded-[5px]'
                      } ${
                        checked
                          ? 'border-[#0b7a5c] bg-[#0b7a5c]'
                          : 'border-[#bcc9db] bg-white'
                      }`}
                    >
                      {checked &&
                        (field.k === 'one' ? (
                          <span className="h-2 w-2 rounded-full bg-white" />
                        ) : (
                          <Check className="h-3 w-3 text-white" strokeWidth={3} />
                        ))}
                    </span>
                    <span>{option}</span>
                  </span>
                </label>
              );
            })}
          </div>

          {err && (
            <div className="mt-1.5 text-[0.85rem] font-semibold text-[#b82d24]" role="alert">
              {err}
            </div>
          )}
        </fieldset>
      );
    }

    const stringVal = typeof values[field.n] === 'string' ? (values[field.n] as string) : '';

    return (
      <div key={field.n} data-name={field.n} className="mb-5">
        <label
          htmlFor={field.n}
          className="mb-2 block text-[0.93rem] font-bold leading-snug text-[#0b1f3a]"
        >
          {field.l}
          {field.o ? (
            <span className="ml-1.5 text-[0.83rem] font-medium text-[#516278]">(opcional)</span>
          ) : (
            <span className="ml-1 font-extrabold text-[#0b7a5c]" aria-hidden="true">
              *
            </span>
          )}
        </label>

        {field.k === 'area' ? (
          <textarea
            id={field.n}
            name={field.n}
            rows={3}
            maxLength={1000}
            required={!field.o}
            value={stringVal}
            aria-invalid={err ? 'true' : undefined}
            onChange={(e) => setTextValue(field.n, e.target.value)}
            className={`min-h-[96px] w-full resize-y rounded-xl border-[1.5px] px-3.5 py-3 text-base text-[#0b1f3a] transition focus:border-[#0f9d76] focus:outline-none focus:ring-[3.5px] focus:ring-[#0f9d76]/20 ${
              err
                ? 'border-[#b82d24] bg-[#fffafa]'
                : 'border-[#d9e2ee] bg-white hover:border-[#bcc9db]'
            }`}
          />
        ) : field.k === 'select' ? (
          <select
            id={field.n}
            name={field.n}
            required={!field.o}
            value={stringVal}
            aria-invalid={err ? 'true' : undefined}
            onChange={(e) => setTextValue(field.n, e.target.value)}
            className={`ra-select min-h-[48px] w-full cursor-pointer rounded-xl border-[1.5px] px-3.5 py-3 text-base text-[#0b1f3a] transition focus:border-[#0f9d76] focus:outline-none focus:ring-[3.5px] focus:ring-[#0f9d76]/20 ${
              err
                ? 'border-[#b82d24] bg-[#fffafa]'
                : 'border-[#d9e2ee] bg-white hover:border-[#bcc9db]'
            }`}
          >
            <option value="">Seleccione…</option>
            {field.v?.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <div className="relative">
            <input
              id={field.n}
              name={field.n}
              type={field.k}
              maxLength={150}
              min={field.k === 'number' ? 0 : undefined}
              inputMode={field.k === 'number' ? 'numeric' : undefined}
              autoComplete={field.ac}
              required={!field.o}
              value={stringVal}
              aria-invalid={err ? 'true' : undefined}
              onChange={(e) => setTextValue(field.n, e.target.value)}
              className={`min-h-[48px] w-full rounded-xl border-[1.5px] px-3.5 py-3 text-base text-[#0b1f3a] transition focus:border-[#0f9d76] focus:outline-none focus:ring-[3.5px] focus:ring-[#0f9d76]/20 ${
                hasKzSuffix ? 'pr-12 tabular-nums' : ''
              } ${
                err
                  ? 'border-[#b82d24] bg-[#fffafa]'
                  : 'border-[#d9e2ee] bg-white hover:border-[#bcc9db]'
              }`}
            />
            {hasKzSuffix && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[#516278]"
              >
                Kz
              </span>
            )}
          </div>
        )}

        {err && (
          <div className="mt-1.5 text-[0.85rem] font-semibold text-[#b82d24]" role="alert">
            {err}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col lg:grid lg:grid-cols-[minmax(350px,430px)_minmax(0,1fr)]">
      {/* Painel lateral / Cabeçalho móvel */}
      <aside className="ra-rail relative overflow-hidden px-5 pb-9 pt-6 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:px-9 lg:pb-8 lg:pt-10">
        <div className="ra-rail-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative z-10 mx-auto flex max-w-[680px] flex-col gap-4 lg:mx-0 lg:h-full lg:max-w-none lg:gap-5">
          {/* Substituir pelo logótipo oficial da Real Account quando disponível */}
          <div className="inline-flex w-fit items-center gap-3 text-xl font-extrabold tracking-tight">
            <span
              aria-hidden="true"
              className="grid h-[34px] w-[34px] flex-none place-items-center rounded-[10px] border border-[#4ee0b4]/45 bg-gradient-to-br from-[#4ee0b4]/25 to-[#0f9d76]/45"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-[18px] w-[18px] text-[#4ee0b4]"
              >
                <path d="M4 19h16" />
                <path d="M6 15V9" />
                <path d="M12 15V5" />
                <path d="M18 15v-4" />
              </svg>
            </span>
            <span>
              Real <span className="text-[#4ee0b4]">Account</span>
            </span>
          </div>

          <h1 className="text-[clamp(1.6rem,3.2vw,2.45rem)] font-extrabold leading-[1.14] tracking-[-0.03em] [text-wrap:balance]">
            Vamos conhecer a sua empresa.
          </h1>
          <p className="max-w-[44ch] text-[0.96rem] text-[#d3e0ef]">
            Responda a algumas perguntas para prepararmos o primeiro contacto de acordo com a sua
            realidade.
          </p>

          <nav aria-label="Progresso do questionário" className="hidden lg:block">
            <ol className="mt-2 grid gap-1.5 border-t border-white/15 pt-5">
              {STEPS.map((s, idx) => {
                const isDone = submittedRef ? true : idx < currentStep;
                const isActive = !submittedRef && idx === currentStep;
                const isReachable = !submittedRef && idx <= maxVisited && idx !== currentStep;

                return (
                  <li key={s.t}>
                    <button
                      type="button"
                      disabled={!isReachable && !isActive}
                      aria-current={isActive ? 'step' : undefined}
                      onClick={() => handleStepJump(idx)}
                      className={`flex w-full items-center gap-3 rounded-[11px] border px-3 py-2 text-left text-[0.9rem] transition ${
                        isActive
                          ? 'border-[#4ee0b4]/40 bg-white/10 font-bold text-white'
                          : isDone
                          ? 'border-transparent bg-transparent font-medium text-[#e2edf8] hover:bg-white/5'
                          : 'cursor-default border-transparent bg-transparent font-medium text-white/65'
                      } ${isReachable ? 'cursor-pointer hover:bg-white/10 hover:text-white' : ''}`}
                    >
                      <span
                        className={`grid h-[26px] w-[26px] flex-none place-items-center rounded-lg border text-[0.78rem] font-bold tabular-nums transition ${
                          isActive
                            ? 'border-[#4ee0b4] bg-[#0f9d76] text-white'
                            : isDone
                            ? 'border-[#4ee0b4]/55 bg-[#4ee0b4]/20 text-[#4ee0b4]'
                            : 'border-white/25 text-white/80'
                        }`}
                      >
                        {isDone ? '✓' : idx + 1}
                      </span>
                      <span className="truncate">{s.t}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="mt-auto hidden gap-3 border-t border-white/15 pt-5 lg:grid">
            <ul className="grid gap-2.5 text-[0.88rem] text-[#d7e4f2]">
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 flex-none text-[#4ee0b4]" strokeWidth={2.4} />
                <span>Preenchimento em cerca de 5 minutos</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 flex-none text-[#4ee0b4]" strokeWidth={2.4} />
                <span>Funciona no telemóvel e no computador</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 flex-none text-[#4ee0b4]" strokeWidth={2.4} />
                <span>Os valores salariais são opcionais</span>
              </li>
            </ul>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5 text-xs text-[#b8cae0]">
              <a
                href={`mailto:${publicContact.email}`}
                className="underline-offset-4 hover:text-white hover:underline"
              >
                {publicContact.email}
              </a>
              <a
                href={directWhatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 underline-offset-4 hover:text-white hover:underline"
              >
                <MessageCircle className="h-3.5 w-3.5 text-[#4ee0b4]" />
                <span>{publicContact.whatsappDisplay}</span>
              </a>
            </div>
          </div>
        </div>
      </aside>

      {/* Conteúdo principal */}
      <main className="relative z-20 -mt-[18px] flex-1 px-3 pb-9 lg:mt-0 lg:flex lg:items-start lg:justify-center lg:px-9 lg:py-11">
        <div className="mx-auto w-full max-w-[700px] rounded-[20px] border border-[#d9e2ee] bg-white px-[18px] pb-6 pt-5 shadow-[0_24px_56px_-28px_rgba(11,31,58,0.18),0_4px_16px_-6px_rgba(11,31,58,0.06)] sm:px-7 sm:py-8 lg:px-9 lg:py-9">
          {!submittedRef ? (
            <>
              {/* Barra de progresso */}
              <div className="mb-6">
                <div className="mb-2.5 flex items-baseline justify-between gap-3">
                  <div className="text-[0.82rem] font-bold tabular-nums text-[#0b7a5c]" aria-live="polite">
                    Passo {currentStep + 1} de {STEPS.length} · {stepData.t}
                  </div>
                  <div className="text-[0.8rem] font-semibold tabular-nums text-[#516278]">
                    {progressPct}%
                  </div>
                </div>
                <div className="h-[7px] overflow-hidden rounded-full bg-[#e7edf5]" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0b7a5c] to-[#0f9d76] transition-[width] duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="mt-2.5 grid grid-cols-6 gap-1.5 lg:hidden" aria-hidden="true">
                  {STEPS.map((s, idx) => (
                    <button
                      key={s.t}
                      type="button"
                      tabIndex={-1}
                      onClick={() => handleStepJump(idx)}
                      className={`h-1 rounded-full transition-colors ${
                        idx === currentStep
                          ? 'bg-[#0b7a5c]'
                          : idx < currentStep
                          ? 'cursor-pointer bg-[#0f9d76]/45'
                          : 'bg-[#e7edf5]'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <form ref={formRef} onSubmit={handleSubmit} noValidate>
                <section key={currentStep} className="ra-step-animate">
                  <h2
                    ref={stepHeadingRef}
                    tabIndex={-1}
                    className="mb-1 text-[clamp(1.32rem,2.2vw,1.55rem)] font-extrabold tracking-tight text-[#0b1f3a] outline-none"
                  >
                    {stepData.t}
                  </h2>
                  <p className="mb-6 text-[0.95rem] text-[#516278]">{stepData.s}</p>

                  {currentStep < STEPS.length - 1 ? (
                    groupedRows.map((row) =>
                      row.title === 'pair' ? (
                        <div key={row.index} className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                          {row.fields.map((f) => renderField(f))}
                        </div>
                      ) : (
                        <React.Fragment key={row.index}>
                          {row.fields.map((f) => renderField(f))}
                        </React.Fragment>
                      )
                    )
                  ) : (
                    <>
                      <div className="mb-5 grid gap-4">
                        {STEPS.slice(0, -1).map((step, sIdx) => {
                          const answered = step.f.filter(
                            (f) => isFieldVisible(f.n) && getFieldValueString(f.n)
                          );
                          if (!answered.length) return null;

                          return (
                            <div
                              key={step.t}
                              className="overflow-hidden rounded-[14px] border border-[#d9e2ee] bg-white"
                            >
                              <div className="flex items-center justify-between gap-3 border-b border-[#d9e2ee] bg-[#f8fafd] px-4 py-2.5">
                                <h3 className="text-[0.88rem] font-extrabold text-[#0b1f3a]">
                                  {sIdx + 1}. {step.t}
                                </h3>
                                <button
                                  type="button"
                                  onClick={() => goToStep(sIdx, true)}
                                  className="min-h-[32px] rounded-lg px-2.5 py-1 text-[0.82rem] font-bold text-[#0b7a5c] transition hover:bg-[#e8f7f2]"
                                >
                                  Editar
                                </button>
                              </div>
                              <dl>
                                {answered.map((f) => (
                                  <div
                                    key={f.n}
                                    className="grid grid-cols-1 gap-1 border-b border-[#eef2f7] px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-3.5"
                                  >
                                    <dt className="text-[0.82rem] font-semibold text-[#516278]">
                                      {f.l}
                                    </dt>
                                    <dd className="whitespace-pre-wrap break-words text-[0.94rem] font-semibold tabular-nums text-[#0b1f3a]">
                                      {getFieldValueString(f.n)}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                          );
                        })}
                      </div>

                      <div data-name="consentimento" className="mb-4">
                        <label
                          className={`flex cursor-pointer items-start gap-3 rounded-[14px] border-[1.5px] p-4 text-[0.9rem] leading-relaxed text-[#0b1f3a] transition ${
                            errors.consentimento
                              ? 'border-[#b82d24] bg-[#fdf0ef]'
                              : 'border-[#bfe7d9] bg-[#e8f7f2]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            id="consentimento"
                            checked={consentimento}
                            onChange={(e) => {
                              setConsentimento(e.target.checked);
                              setErrors((prev) => {
                                const copy = { ...prev };
                                delete copy.consentimento;
                                return copy;
                              });
                            }}
                            className="mt-0.5 h-[22px] w-[22px] flex-none cursor-pointer accent-[#0b7a5c]"
                          />
                          <span>
                            Autorizo a Real Account a tratar estes dados para analisar o meu pedido e
                            contactar-me, nos termos da Lei n.º 22/11, de 17 de Junho. Posso pedir o
                            acesso, a correcção ou a eliminação dos dados.
                          </span>
                        </label>
                        {errors.consentimento && (
                          <div className="mt-1.5 text-[0.85rem] font-semibold text-[#b82d24]" role="alert">
                            {errors.consentimento}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* Campo-armadilha anti-spam */}
                  <input
                    name="website"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="absolute -left-[9999px]"
                  />

                  {sendError && (
                    <div
                      role="alert"
                      className="mt-3.5 rounded-xl border border-[#f4c6c2] bg-[#fdf0ef] px-4 py-3 text-[0.92rem] font-semibold text-[#b82d24]"
                    >
                      {sendError}
                    </div>
                  )}

                  <div className="mt-6 flex flex-col-reverse gap-2.5 border-t border-[#d9e2ee] pt-5 sm:flex-row sm:items-center sm:justify-between">
                    {currentStep > 0 ? (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => goToStep(currentStep - 1, true)}
                        className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#edf2f8] px-5 py-3 text-[0.97rem] font-bold text-[#0b1f3a] transition hover:bg-[#e1e8f2] disabled:opacity-60 sm:w-auto sm:min-w-[128px]"
                      >
                        ← Voltar
                      </button>
                    ) : (
                      <div className="hidden sm:block" />
                    )}

                    <button
                      type="submit"
                      disabled={sending}
                      className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#0b7a5c] px-6 py-3 text-[0.97rem] font-bold text-white shadow-[0_8px_20px_-10px_rgba(11,122,92,0.7)] transition hover:bg-[#08644b] disabled:cursor-wait disabled:opacity-65 sm:ml-auto sm:w-auto sm:min-w-[190px]"
                    >
                      {sending
                        ? 'A enviar…'
                        : sendError
                        ? 'Tentar novamente'
                        : currentStep === STEPS.length - 1
                        ? 'Enviar respostas ✓'
                        : 'Continuar →'}
                    </button>
                  </div>
                </section>
              </form>
            </>
          ) : (
            <div className="px-1 py-4 text-center">
              <div
                aria-hidden="true"
                className="mx-auto mb-4 grid h-[68px] w-[68px] place-items-center rounded-[20px] border-[1.5px] border-[#bfe7d9] bg-[#e8f7f2] text-[#0b7a5c]"
              >
                <Check className="h-8 w-8" strokeWidth={2.5} />
              </div>

              <h2
                ref={doneHeadingRef}
                tabIndex={-1}
                className="mb-2 text-2xl font-extrabold tracking-tight text-[#0b1f3a] outline-none"
              >
                Respostas enviadas
              </h2>
              <p className="mx-auto max-w-[46ch] text-[0.97rem] text-[#516278]">
                Obrigado, {getFieldValueString('nome')}. A equipa da Real Account irá contactá-lo
                brevemente.
              </p>

              <div className="mx-auto mt-5 flex max-w-[360px] items-center justify-between gap-3 rounded-xl border border-[#d9e2ee] bg-[#f8fafd] px-3.5 py-3">
                <div className="text-left">
                  <span className="block text-xs font-semibold text-[#516278]">
                    Referência do pedido
                  </span>
                  <span className="font-mono-code text-[0.92rem] font-semibold text-[#0b1f3a]">
                    {submittedRef}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] bg-[#e9eff7] px-3 py-1.5 text-xs font-bold text-[#0b1f3a] transition hover:bg-[#dce5f1]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copiedRef ? 'Copiada ✓' : 'Copiar'}</span>
                </button>
              </div>

              <div className="mx-auto mt-4 max-w-[380px] rounded-xl border border-[#bfe7d9] bg-[#e8f7f2] px-4 py-3 text-left text-[0.86rem] text-[#0b1f3a]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-[#0b7a5c]">Relatório PDF gerado</p>
                    <p className="mt-0.5 text-xs text-[#516278]">
                      {generatedPdf?.filename || `Relatorio-RealAccount-${submittedRef}.pdf`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-[#0b7a5c]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#0b7a5c] transition hover:bg-[#f4fbf8]"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    <span>Baixar PDF</span>
                  </button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#354860]">
                  Abra o WhatsApp abaixo e anexe este relatório PDF na conversa com a Real Account.
                </p>
              </div>

              <div className="mx-auto mt-5 flex max-w-[380px] flex-col gap-2.5">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#126e42] px-5 py-3 text-[0.97rem] font-bold text-white transition hover:bg-[#0e5835]"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Enviar relatório no WhatsApp</span>
                </a>
                {canSharePdf && (
                  <button
                    type="button"
                    onClick={handleSharePdf}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#bfe7d9] bg-[#e8f7f2] px-5 py-2.5 text-[0.92rem] font-bold text-[#0b7a5c] transition hover:bg-[#d8f2e9]"
                  >
                    <Share2 className="h-4 w-4" />
                    <span>Partilhar PDF directamente</span>
                  </button>
                )}
                <a
                  href={emailHref}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#d9e2ee] bg-white px-5 py-2.5 text-[0.92rem] font-bold text-[#0b1f3a] transition hover:bg-[#f8fafd]"
                >
                  <Mail className="h-4 w-4 text-[#0b7a5c]" />
                  <span>Enviar email para {publicContact.email}</span>
                </a>
              </div>
            </div>
          )}

          {/* Rodapé móvel discreto */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#eef2f7] pt-4 text-xs text-[#516278] lg:hidden">
            <a href={`mailto:${publicContact.email}`} className="hover:underline">
              {publicContact.email}
            </a>
            <a
              href={directWhatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[#0b7a5c] underline-offset-2 hover:underline"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>{publicContact.whatsappDisplay}</span>
            </a>
          </div>
        </div>
      </main>
    </div>
  );
};
