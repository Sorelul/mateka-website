// Ca la site: eslint-config-next 16 exportă direct config-uri „flat”.
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: false,
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^(_|ignore)',
        },
      ],
    },
  },
  {
    ignores: [
      '.next/',
      // Build-urile lucrătorilor care rulează în paralel (NEXT_DIST_DIR=.next-…).
      '.next-*/',
      // Fișierul de pornire pentru Passenger e CommonJS (require), intenționat.
      'server.cjs',
      'next-env.d.ts',
    ],
  },
]

export default eslintConfig
