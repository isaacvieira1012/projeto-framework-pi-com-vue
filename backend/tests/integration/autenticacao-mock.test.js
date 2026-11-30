// Confere o mock de teste que os módulos vão usar: perfil por header, 401 sem header, permitir real.
jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const express = require('express');
const request = require('supertest');
const { autenticar, permitir, comoPerfil } = require('../helpers/autenticacao');
const { tratarErros } = require('../../src/middlewares/erros');

const app = express();
app.get('/api/so-gestao', autenticar, permitir('admin', 'supervisor'), (req, res) => res.json({ dados: req.usuario }));
app.use(tratarErros);

test('sem header de teste → 401', async () => {
  const res = await request(app).get('/api/so-gestao');
  expect(res.status).toBe(401);
});

test.each(['admin', 'supervisor'])('%s → 200', async (perfil) => {
  const res = await comoPerfil(request(app).get('/api/so-gestao'), perfil, 7);
  expect(res.status).toBe(200);
  expect(res.body.dados).toMatchObject({ id: 7, perfil });
});

test.each(['operador', 'visualizador'])('%s → 403', async (perfil) => {
  const res = await comoPerfil(request(app).get('/api/so-gestao'), perfil);
  expect(res.status).toBe(403);
});
