// CPF (SPEC.md §7.7, SPEC-beneficiarios regras 2 e 3). Guardado sem máscara (11 dígitos);
// exibido mascarado para quem não é admin. Usado por beneficiários e voluntários.

/** Tira pontos, traço e espaços. '123.456.789-09' → '12345678909'. Não valida. */
function normalizarCpf(cpf) {
  return String(cpf ?? '').replace(/[.\-\s]/g, '');
}

function digitoVerificador(digitos, pesoInicial) {
  let soma = 0;
  for (let i = 0; i < digitos.length; i += 1) {
    soma += Number(digitos[i]) * (pesoInicial - i);
  }
  const resto = (soma * 10) % 11;
  return resto === 10 ? 0 : resto;
}

/** true se o CPF (com ou sem pontuação) tem 11 dígitos, não é sequência repetida e os dígitos verificadores batem. */
function validarCpf(cpf) {
  const digitos = normalizarCpf(cpf);
  if (!/^\d{11}$/.test(digitos)) return false;
  if (/^(\d)\1{10}$/.test(digitos)) return false;
  const primeiro = digitoVerificador(digitos.slice(0, 9), 10);
  const segundo = digitoVerificador(digitos.slice(0, 10), 11);
  return primeiro === Number(digitos[9]) && segundo === Number(digitos[10]);
}

/** '12345678901' (ou '123.456.789-01') → '***.456.789-**'. Sem CPF → null. */
function mascararCpf(cpf) {
  if (cpf === null || cpf === undefined || cpf === '') return null;
  const digitos = String(cpf).replace(/\D/g, '');
  if (digitos.length !== 11) return '***.***.***-**';
  return `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`;
}

/** Monta um CPF válido a partir de 9 dígitos (para testes e dados fictícios). */
function completarCpf(nove) {
  const base = String(nove).padStart(9, '0').slice(0, 9);
  const primeiro = digitoVerificador(base, 10);
  const segundo = digitoVerificador(`${base}${primeiro}`, 11);
  return `${base}${primeiro}${segundo}`;
}

module.exports = { normalizarCpf, validarCpf, mascararCpf, completarCpf };
