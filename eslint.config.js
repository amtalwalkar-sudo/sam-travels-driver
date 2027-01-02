import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/application/**',
                '**/infrastructure/**',
                '**/overlay-engine/**',
                '**/android/**',
                '**/features/**',
                '**/app/**',
                'react',
                'react-dom',
                '@capacitor/**',
              ],
              message:
                'Domain rules must remain independent of application, platform, UI, and shell layers.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/application/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/infrastructure/**',
                '**/overlay-engine/**',
                '**/android/**',
                '**/features/**',
                '**/app/**',
                'react',
                'react-dom',
                '@capacitor/**',
              ],
              message:
                'Application use cases may depend on domain and ports, not infrastructure or presentation.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/app/AppShell.tsx',
      'src/app/components/**/*.{ts,tsx}',
      'src/app/shell/**/*.{ts,tsx}',
      'src/app/layout/**/*.{ts,tsx}',
      'src/app/navigation/NavigationRegistry.ts',
      'src/app/navigation/registry.ts',
      'src/app/surfaces/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/features/**',
                '**/application/**',
                '**/infrastructure/**',
                '**/overlay-engine/**',
                '**/android/**',
                '@capacitor/**',
              ],
              message:
                'The app shell, layout, navigation, and surface composition must remain feature-agnostic.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/features/**/*.{ts,tsx}', 'src/overlay-form/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/infrastructure/persistence/**',
                '**/infrastructure/platform/**',
                '**/overlay-engine/**',
                '**/android/**',
                '@capacitor/android',
              ],
              message:
                'Feature UI must use application contracts and shared UI primitives, not app composition, persistence, or concrete platform adapters.',
            },
            {
              regex:
                '(^|/)app/(?!ui(?:/|$)|components/SwipeAction(?:\\.|/|$)|features/FeatureDefinition(?:\\.|/|$))',
              message:
                'Feature UI must not import app composition; only explicit shared UI and feature contracts are allowed.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.es2022 },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
)
