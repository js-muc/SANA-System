
## Description
Adds an email-based password recovery flow using Supabase Auth.

- Adds a **Forgot password?** link on the sign-in form.
- Adds a forgot-password page that sends a password-reset email and directs users to `/reset-password`.
- Adds a reset-password page with recovery-link validation, password confirmation, error states, and success actions.
- Updates auth state handling to recognize password-recovery sessions and expose reset/update-password actions.
- Adds password-recovery test coverage and updates existing auth mocks.

Fixes # (issue, if applicable)

## Type of change
<!-- Please delete options that are not relevant. -->
- [ ] Bug fix (non-breaking change which fixes an issue)
- [x] New feature (non-breaking change which adds functionality)
- [ ] Breaking change (fix or feature that would cause existing functionality to not work as expected)
- [ ] Documentation update

## How Has This Been Tested?
<!-- Please describe the tests that you ran to verify your changes. -->
- [X] Unit tests pass (`npm run test`)
- [X] Linter passes (`npm run lint`)
- [X] I have tested the UI manually in the browser.

## Checklist:
- [X] My code follows the style guidelines of this project
- [X] I have performed a self-review of my own code
- [X] I have commented my code, particularly in hard-to-understand areas
- [X] My changes generate no new warnings
