export interface StepField {
  n: string;
  l: string;
  k: 'text' | 'email' | 'tel' | 'number' | 'area' | 'select' | 'one' | 'many';
  v?: string[];
  ac?: string;
  o?: 1;
  half?: 1;
}

export interface StepDefinition {
  t: string;
  s: string;
  f: StepField[];
}

export const REAL_ACCOUNT_CONTACT = {
  email: 'contacto@realaccount.ao',
  whatsapp: '244923799887',
  whatsappDisplay: '+244 923 799 887',
} as const;

export const LEAD_STATUSES = [
  'Novo',
  'Contactado',
  'Reunião marcada',
  'Proposta enviada',
  'Cliente',
  'Perdido',
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const STEPS: StepDefinition[] = [
  {
    t: 'Registo',
    s: 'Os seus dados, para sabermos com quem falar.',
    f: [
      { n: 'nome', l: 'Nome completo', k: 'text', ac: 'name', half: 1 },
      { n: 'cargo', l: 'Cargo na empresa', k: 'text', ac: 'organization-title', half: 1 },
      { n: 'empresa', l: 'Nome da empresa', k: 'text', ac: 'organization', half: 1 },
      { n: 'nif', l: 'NIF da empresa', k: 'text', o: 1, half: 1 },
      { n: 'telefone', l: 'Telefone / WhatsApp', k: 'tel', ac: 'tel', half: 1 },
      { n: 'email', l: 'Email', k: 'email', ac: 'email', half: 1 },
    ],
  },
  {
    t: 'A sua empresa',
    s: 'Localização, actividade e antiguidade.',
    f: [
      {
        n: 'provincia',
        l: '1. Onde está localizada a empresa? — Província',
        k: 'select',
        v: [
          'Bengo',
          'Benguela',
          'Bié',
          'Cabinda',
          'Cuando',
          'Cuanza Norte',
          'Cuanza Sul',
          'Cubango',
          'Cunene',
          'Huambo',
          'Huíla',
          'Icolo e Bengo',
          'Luanda',
          'Lunda Norte',
          'Lunda Sul',
          'Malanje',
          'Moxico',
          'Moxico Leste',
          'Namibe',
          'Uíge',
          'Zaire',
        ],
      },
      { n: 'endereco', l: 'Município, bairro e rua', k: 'text' },
      { n: 'objecto', l: '2. Qual é o objecto social da empresa? (O que faz a empresa)', k: 'area' },
      {
        n: 'antiguidade',
        l: '3. A empresa existe há quanto tempo?',
        k: 'one',
        v: ['Em constituição', 'Menos de 1 ano', '1 a 3 anos', '4 a 10 anos', 'Mais de 10 anos'],
      },
    ],
  },
  {
    t: 'Equipa',
    s: 'Estrutura de trabalhadores e remuneração.',
    f: [
      {
        n: 'trabalhadores',
        l: '4. Quantos trabalhadores tem a empresa?',
        k: 'one',
        v: ['Nenhum', '1 a 5', '6 a 10', '11 a 25', '26 a 50', '51 a 100', 'Mais de 100'],
      },
      {
        n: 'categorias',
        l: '5. Em que categorias estão repartidos os funcionários ou que tarefas exercem?',
        k: 'many',
        o: 1,
        v: [
          'Direcção / Gestão',
          'Administrativos',
          'Finanças / Contabilidade',
          'Comercial / Vendas',
          'Operações / Produção',
          'Técnicos',
          'Motoristas / Logística',
          'Limpeza / Segurança',
          'Outras',
        ],
      },
      { n: 'categorias_detalhe', l: 'Detalhe ou número de pessoas por categoria', k: 'area', o: 1 },
      { n: 'salario_min', l: '6. Salário mínimo praticado (Kz)', k: 'number', o: 1, half: 1 },
      { n: 'salario_max', l: 'Salário máximo praticado (Kz)', k: 'number', o: 1, half: 1 },
    ],
  },
  {
    t: 'Dimensão financeira',
    s: 'Valores aproximados. Não pedimos números de conta.',
    f: [
      {
        n: 'facturacao',
        l: '7. Qual é a média de facturação mensal da empresa? (Quanto factura por mês, mais ou menos)',
        k: 'one',
        v: [
          'Ainda não factura',
          'Até 1 milhão Kz',
          'Mais de 1 até 5 milhões Kz',
          'Mais de 5 até 20 milhões Kz',
          'Mais de 20 até 50 milhões Kz',
          'Mais de 50 até 100 milhões Kz',
          'Mais de 100 milhões Kz',
          'Prefiro falar em reunião',
        ],
      },
      {
        n: 'num_contas',
        l: '8. Quantas contas bancárias tem e em que bancos?',
        k: 'one',
        v: ['Nenhuma', '1', '2', '3', '4 ou mais'],
      },
      {
        n: 'bancos',
        l: 'Em que bancos?',
        k: 'many',
        o: 1,
        v: [
          'BAI',
          'BFA',
          'BIC',
          'Atlântico',
          'BPC',
          'Standard Bank',
          'Sol',
          'BCI',
          'BNI',
          'Caixa Angola',
          'Keve',
          'Access Bank',
          'Outro',
        ],
      },
    ],
  },
  {
    t: 'Facturação e contabilidade',
    s: 'Software e histórico contabilístico.',
    f: [
      { n: 'tem_software', l: '9. Possui um software de facturação?', k: 'one', v: ['Sim', 'Não'] },
      { n: 'software', l: 'Qual é o software?', k: 'text', o: 1 },
      {
        n: 'contabilidade',
        l: '10. Já teve contabilidade antes ou é a primeira vez que solicita serviços de contabilidade?',
        k: 'one',
        v: ['Sim, temos actualmente', 'Sim, já tivemos', 'Não, é a primeira vez'],
      },
    ],
  },
  {
    t: 'Confirmar e enviar',
    s: 'Reveja as respostas antes de enviar.',
    f: [],
  },
];

export const ALL_FIELDS = STEPS.flatMap((s) => s.f);
