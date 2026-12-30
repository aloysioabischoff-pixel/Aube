const path = require('path');
const express = require('express');
const session = require('express-session');

const app = express();

// Middlewares de parsing e arquivos estáticos
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, 'Aube', 'public')));

// Configuração de sessão
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'aube-dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 8 // 8 horas
    }
  })
);

// Configuração do EJS (ajuste o caminho se mover Aube/views para ./views)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'Aube', 'views'));

// Helper de flash message simples via sessão
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

function setFlash(req, type, message) {
  req.session.flash = { type, message };
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    setFlash(req, 'error', 'Faça login para acessar o painel.');
    return res.redirect('/login');
  }
  next();
}

// Dados iniciais (mock em memória para validar as views antes do MongoDB)
const demoUser = {
  id: 'u-1',
  nome: 'Aloysio Bischoff',
  email: 'admin@aube.local',
  senha: '123', // Apenas para teste local; migre para hash + MongoDB
  role: 'admin'
};

const state = {
  clientes: [
    { id: 1, nome: 'Ateliê Serra Gaúcha', cidade: 'Picada Café - RS' },
    { id: 2, nome: 'Couro & Estilo', cidade: 'Novo Hamburgo - RS' }
  ],
  produtos: [
    { id: 1, sku: 'AUB-01', nome: 'Bolsa Tote Couro Legítimo', preco: 389.9, estoque: 12 },
    { id: 2, sku: 'AUB-02', nome: 'Carteira Slim Caramelo', preco: 129.0, estoque: 28 }
  ],
  lotes: [
    { id: 'L-101', produto: 'Bolsa Tote Couro Legítimo', quantidade: 20, status: 'Concluído' },
    { id: 'L-102', produto: 'Carteira Slim Caramelo', quantidade: 40, status: 'Em produção' }
  ],
  vendas: [
    { data: '2026-12-20', produto: 'Bolsa Tote Couro Legítimo', qtd: 2, total: 779.8 },
    { data: '2026-12-22', produto: 'Carteira Slim Caramelo', qtd: 3, total: 387.0 }
  ]
};

// Rotas de autenticação
app.get('/', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.redirect('/login');
});

app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('login', { erro: null });
});

app.post('/login', (req, res) => {
  const email = (req.body.email || '').trim().toLowerCase();
  const senha = req.body.senha || '';

  if (email === demoUser.email && senha === demoUser.senha) {
    req.session.user = {
      id: demoUser.id,
      nome: demoUser.nome,
      email: demoUser.email,
      role: demoUser.role
    };
    setFlash(req, 'success', `Bem-vindo, ${demoUser.nome}!`);
    return res.redirect('/dashboard');
  }

  return res.status(401).render('login', { erro: 'E-mail ou senha inválidos.' });
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

// Dashboard
app.get('/dashboard', requireAuth, (req, res) => {
  const totalVendas = state.vendas.reduce((acc, item) => acc + item.total, 0);
  const estoqueProdutos = state.produtos.reduce((acc, p) => acc + p.estoque, 0);

  res.render('dashboard', {
    hoje: new Date().toISOString().slice(0, 10),
    kpis: {
      clientes: state.clientes.length,
      produtos: state.produtos.length,
      lotes: state.lotes.length,
      faturamento: totalVendas
    },
    clientes: state.clientes,
    produtos: state.produtos,
    estoqueProdutos
  });
});

// Produtos (listagem, filtro e edição básica)
app.get('/produtos', requireAuth, (req, res) => {
  const pesquisar = (req.query.pesquisar || '').trim();
  const editId = Number(req.query.edit || 0);
  const produtoEdicao = state.produtos.find((p) => p.id === editId) || null;

  const filtrados = pesquisar
    ? state.produtos.filter((p) =>
        p.nome.toLowerCase().includes(pesquisar.toLowerCase())
      )
    : state.produtos;

  res.render('produtos/index', {
    produtos: filtrados,
    produtoEdicao,
    pesquisar
  });
});

app.post('/produtos', requireAuth, (req, res) => {
  const { id, sku, nome, preco, estoque } = req.body;
  const parsedPreco = Number(preco) || 0;
  const parsedEstoque = Number(estoque) || 0;

  if (id) {
    const alvo = state.produtos.find((p) => p.id === Number(id));
    if (alvo) {
      alvo.sku = sku || alvo.sku;
      alvo.nome = nome || alvo.nome;
      alvo.preco = parsedPreco;
      alvo.estoque = parsedEstoque;
      setFlash(req, 'success', 'Produto atualizado.');
    }
  } else {
    const novoId = state.produtos.length
      ? Math.max(...state.produtos.map((p) => p.id)) + 1
      : 1;
    state.produtos.push({
      id: novoId,
      sku: sku || `AUB-0${novoId}`,
      nome: nome || 'Novo produto',
      preco: parsedPreco,
      estoque: parsedEstoque
    });
    setFlash(req, 'success', 'Produto cadastrado.');
  }

  res.redirect('/produtos');
});

// Lotes
app.get('/lotes', requireAuth, (req, res) => {
  const statusFiltro = (req.query.status || '').trim();
  const lotesFiltrados = statusFiltro
    ? state.lotes.filter((l) => l.status === statusFiltro)
    : state.lotes;

  res.render('lotes/index', {
    lotes: lotesFiltrados,
    filtros: { status: statusFiltro }
  });
});

// Relatórios
app.get('/relatorios', requireAuth, (req, res) => {
  const totalVendas = state.vendas.reduce((acc, item) => acc + item.total, 0);

  res.render('relatorios/index', {
    linhas: state.vendas,
    totalVendas,
    filtros: {}
  });
});

// Fallback 404
app.use((req, res) => {
  res.status(404).send('Rota não encontrada.');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor Aube rodando em http://localhost:${PORT}`);
});
