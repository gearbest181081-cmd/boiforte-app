// Verificação do código (npm run lint). Roda no CI antes dos testes: erro ou aviso aqui para a publicação.
// As exceções abaixo são de propósito e estão explicadas em cada uma.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  // resumo.js é gerado (npm run gerar-funcoes) a partir de src/resumoDia.ts, que já é verificado.
  { ignores: ['ios/**', 'android/**', 'dist/**', 'node_modules/**', 'coverage/**', 'e2e/screens/**', 'supabase/functions/_shared/resumo.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Só as duas regras clássicas dos hooks (as do React Compiler, no "recommended" novo, não se aplicam a este app).
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // "_" na frente = sobra de propósito (ex.: const { id: _i, ...resto } = x, para tirar o id de um registro).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_', ignoreRestSiblings: true }],
      // let [de, ate] = ...: basta uma das duas mudar para valer o let.
      'prefer-const': ['error', { destructuring: 'all' }],
      // Espaço invisível (NBSP do Intl pt-BR, BOM) dentro de expressão regular é para trocar ou tirar esse caractere.
      'no-irregular-whitespace': ['error', { skipRegExps: true }],
      // No app não fica console.* esquecido: onde precisa, há um eslint-disable com o motivo.
      'no-console': 'error',
      // "any" só nas bordas sem tipos (reconhecimento de voz do navegador, ganchos do Dexie, testes); o tsc já roda em modo strict.
      '@typescript-eslint/no-explicit-any': 'off',
      // As mensagens de erro são reescritas em português para a pessoa de propósito; "cause" pede lib ES2022 (o app usa ES2020).
      'preserve-caught-error': 'off',
    },
  },
  // Funções do servidor (Deno): o console é o registro (Logs do Supabase).
  { files: ['supabase/functions/**/*.ts'], languageOptions: { globals: { Deno: 'readonly' } }, rules: { 'no-console': 'off' } },
  // ler-foto (IA): tira caracteres de controle do texto que a IA devolve. O arquivo fica como está até a IA ser configurada.
  { files: ['supabase/functions/_shared/foto.ts'], rules: { 'no-control-regex': 'off' } },
  // Service worker: __FILES__ é trocado pela lista de arquivos no build (vite.config.ts).
  { files: ['src/sw-template.js'], languageOptions: { globals: { ...globals.serviceworker, __FILES__: 'readonly' } } },
  // Service worker da raiz do site (só para quem instalou o app quando ele abria na raiz).
  { files: ['site/sw.js'], languageOptions: { globals: { ...globals.serviceworker } } },
  // Testes, teste no celular simulado e scripts de apoio: o console é a saída deles.
  {
    files: ['e2e/**/*.cjs', 'scripts/**/*.{cjs,mjs,ts}', 'src/**/*.test.ts'],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      // nos falsos do navegador (e2e): this.onresult && this.onresult(...)
      '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true }],
    },
  },
);
