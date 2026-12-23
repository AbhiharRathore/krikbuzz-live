import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/node_modules/', '**/dist/', '**/coverage/', 'docs/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ['apps/web/**'], ...reactHooks.configs.flat.recommended },
  prettier,
);
