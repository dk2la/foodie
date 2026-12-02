import type { ToolSet } from "ai";

/**
 * The tools the Nutritionist's model may call. None yet: building a Meal Plan, creating a
 * Recipe and replacing a Planned Meal come as Proposals (#72–#74) and are registered here.
 */
export function nutritionistTools(): ToolSet {
  return {};
}
