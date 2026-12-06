import type { DietaryRestrictions } from "@foodie/shared";
import { parseDeviceAnswers, serializeDeviceAnswers } from "./onboarding-answers";
import { storage } from "./storage";

// Onboarding is shown once per install: finishing or skipping it is remembered on the device.

const DONE_KEY = "onboardingDone";
const ANSWERS_KEY = "onboardingAnswers";

export function isOnboardingDone(): boolean {
  return storage.getBoolean(DONE_KEY) === true;
}

export function finishOnboarding() {
  storage.set(DONE_KEY, true);
}

/** Keeps diet and allergy answers given without health consent on this device only (ADR 0070). */
export function keepAnswersOnDevice(answers: DietaryRestrictions | null) {
  if (answers) storage.set(ANSWERS_KEY, serializeDeviceAnswers(answers));
  else storage.remove(ANSWERS_KEY);
}

/** The answers kept on this device, if any. */
export function deviceAnswers(): DietaryRestrictions | null {
  return parseDeviceAnswers(storage.getString(ANSWERS_KEY));
}

/** Forgets the kept answers: they are in the Health Profile now, or the account is gone. */
export function forgetDeviceAnswers() {
  storage.remove(ANSWERS_KEY);
}
