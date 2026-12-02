import { storage } from "./storage";

// Onboarding is shown once per install: finishing or skipping it is remembered on the device.

const DONE_KEY = "onboardingDone";

export function isOnboardingDone(): boolean {
  return storage.getBoolean(DONE_KEY) === true;
}

export function finishOnboarding() {
  storage.set(DONE_KEY, true);
}
