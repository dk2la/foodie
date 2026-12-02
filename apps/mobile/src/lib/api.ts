import type { AppType } from "@foodie/api";
import Constants from "expo-constants";
import { hc } from "hono/client";
import { apiUrlFrom } from "./api-url";

export const api = hc<AppType>(apiUrlFrom(Constants.expoConfig?.extra));
