# Repository instructions for coding agents

Before making any relevant application, backend, database, Android, UI/UX, build, CI/CD, infrastructure, deployment, integration, backup, or environment-configuration change:

1. Read `docs/RELEASE_ARCHITECTURE.md` in full.
2. Follow its mandatory pre-change checklist.
3. Treat its Test/Production isolation and release-promotion rules as binding.
4. If the requested change conflicts with the document or current repository state, stop and explain the conflict before proceeding. Do not silently weaken the architecture.
5. Do not claim that an environment is isolated, a feature is accepted, or a release is safe unless the relevant evidence has been checked.

Keep this file and `docs/RELEASE_ARCHITECTURE.md` in scope when reviewing relevant pull requests. Update the architecture document only when the user explicitly approves an amendment.
