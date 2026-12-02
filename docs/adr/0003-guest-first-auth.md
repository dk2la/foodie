# Guest first, sign-in later; Better Auth inside the API

On first launch a Guest is created without registration; later they can link Apple / Google / email without losing data. Authentication is Better Auth inside our API, with users stored in our own table. This keeps onboarding frictionless, yet every AI request is still tied to a User (Quotas, Trial Imports), and there is no dependency on an external auth provider.
