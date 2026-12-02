import { QueryClient } from "@tanstack/react-query";

/** The app's query cache; a module so code outside components (the Pro gate) can refresh it. */
export const queryClient = new QueryClient();
