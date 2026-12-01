/** Real Account - recepção de leads: Google Sheets + aviso por email */
const EMAIL_EQUIPA = 'contacto@realaccount.ao'; // vários: separar por vírgulas
const FOLHA = 'Leads';

// [chave, título da coluna, obrigatório]
const CAMPOS = [
  ['nome','Nome',true], ['cargo','Cargo',true], ['empresa','Empresa',true], ['nif','NIF',false],
  ['telefone','Telefone/WhatsApp',true], ['email','Email',true], ['provincia','Província',true],
  ['endereco','Endereço',true], ['objecto','Objecto social',true],
  ['antiguidade','Antiguidade',true], ['trabalhadores','N.º trabalhadores',true],
  ['categorias','Categorias',false], ['categorias_detalhe','Detalhe das categorias',false],
  ['salario_min','Salário mínimo (Kz)',false], ['salario_max','Salário máximo (Kz)',false],
  ['facturacao','Facturação mensal',true], ['num_contas','N.º contas',true], ['bancos','Bancos',false],
  ['tem_software','Usa software',true], ['software','Software',false],
  ['contabilidade','Contabilidade anterior',true], ['consentimento','Consentimento',true]
];
const ESTADOS = ['Novo','Contactado','Reunião marcada','Proposta enviada','Cliente','Perdido'];

/** Executar UMA vez no editor: cria a folha e pede as autorizações */
function configurar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(FOLHA) || ss.insertSheet(FOLHA);
  const titulos = ['Data','Referência','Estado'].concat(CAMPOS.map(c => c[1]));
  sh.getRange(1, 1, 1, titulos.length).setValues([titulos])
    .setFontWeight('bold').setBackground('#0b1f3a').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  const regra = SpreadsheetApp.newDataValidation().requireValueInList(ESTADOS, true).build();
  sh.getRange(2, 3, sh.getMaxRows() - 1, 1).setDataValidation(regra);
  if (!sh.getFilter()) sh.getRange(1, 1, sh.getMaxRows(), titulos.length).createFilter();
  MailApp.getRemainingDailyQuota(); // força a autorização de email
}

function doPost(e) {
  try {
    if (!e || !e.postData || e.postData.contents.length > 20000) return responder(false, 'pedido inválido');
    const d = JSON.parse(e.postData.contents);
    if (d.website) return responder(true); // campo-armadilha preenchido = robô

    const limpar = v => String(v == null ? '' : v).trim().slice(0, 1000);
    const ref = limpar(d.id);
    if (!/^RA-[A-Z0-9]+-[A-Z0-9]+$/.test(ref)) return responder(false, 'referência inválida');
    if (CAMPOS.some(c => c[2] && !limpar(d[c[0]]))) return responder(false, 'faltam campos');
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(limpar(d.email))) return responder(false, 'email inválido');

    const valores = CAMPOS.map(c => limpar(d[c[0]]));
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FOLHA);
      const n = sh.getLastRow() - 1;
      // evita duplicados quando o cliente repete o envio
      if (n > 0 && sh.getRange(2, 2, n, 1).getValues().some(r => r[0] === ref)) {
        return responder(true, null, false);
      }
      sh.appendRow([new Date(), ref, 'Novo'].concat(valores.map(seguro)));
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    // Se o email falhar, o lead já está guardado na folha
    let emailOk = false;
    try {
      avisarEquipa(ref, d, limpar);
      emailOk = true;
    } catch (err) {
      console.error('Email: ' + err);
    }
    return responder(true, null, emailOk);
  } catch (err) {
    console.error(err);
    return responder(false, 'erro interno');
  }
}

// Impede que texto do cliente seja interpretado como fórmula (e preserva o "+" e zeros)
function seguro(v) { return v ? "'" + v : ''; }

function avisarEquipa(ref, d, limpar) {
  const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  let tel = limpar(d.telefone).replace(/\D/g, '');
  if (tel.length === 9) tel = '244' + tel;
  // Resumo no email; dados financeiros e salariais ficam só na folha (acesso restrito)
  const resumo = ['nome','cargo','empresa','telefone','email','provincia','antiguidade','trabalhadores','tem_software','contabilidade'];
  const linhas = CAMPOS.filter(c => resumo.indexOf(c[0]) >= 0).map(c =>
    '<tr><td style="padding:6px 12px;color:#5b6b82">' + c[1] + '</td><td style="padding:6px 12px"><b>' +
    esc(limpar(d[c[0]])) + '</b></td></tr>').join('');
  const botao = (url, texto, cor) => '<a href="' + url + '" style="display:inline-block;margin:6px 6px 0 0;padding:11px 18px;border-radius:8px;color:#fff;text-decoration:none;background:' + cor + '">' + texto + '</a>';
  MailApp.sendEmail({
    to: EMAIL_EQUIPA,
    replyTo: limpar(d.email),
    name: 'Leads Real Account',
    subject: 'Novo lead: ' + limpar(d.empresa).replace(/[\r\n]+/g, ' ').slice(0, 100) + ' (' + ref + ')',
    htmlBody: '<h2 style="color:#0b1f3a">Novo lead recebido</h2><table>' + linhas + '</table><p>' +
      botao('https://wa.me/' + tel, 'Responder no WhatsApp', '#136f43') +
      botao(SpreadsheetApp.getActiveSpreadsheet().getUrl(), 'Abrir a folha completa', '#0b1f3a') + '</p>'
  });
}

function responder(ok, erro, emailSent) {
  return ContentService.createTextOutput(JSON.stringify({
    ok: ok,
    emailSent: Boolean(emailSent),
    error: erro || null
  })).setMimeType(ContentService.MimeType.JSON);
}
