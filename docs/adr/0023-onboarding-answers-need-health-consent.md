# Onboarding answers are saved only with health consent, and completion is kept on the device

Onboarding asks for the Goal, diet type, allergies and body measurements. All of them are Health Profile fields, and ADR 0018 stores none of them without consent. So the answers stay in the app until the last step, which shows the "not medical advice" disclaimer, then asks for consent, then the measurements. Agreeing saves every answer given over what the Health Profile already holds; declining saves nothing, and the User can fill in the Health Profile later in Profile.

Whether onboarding was finished or skipped is a flag on the device (MMKV), not a field of the User: it is shown once per install, without waiting for the API.

## Consequences

- A User who declines consent lands on an unfiltered catalog: the dietary filters (#48) read the Health Profile, which is empty.
- Reinstalling the app shows onboarding again; answers saved before are kept and only overwritten by new ones.
