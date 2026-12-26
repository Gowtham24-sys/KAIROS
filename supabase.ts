import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://tpjcbvuxrkjxgseiedwq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Y55Tvl05_HgMNL15QhSDkw_EPFCHAzz";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export async function callFallBackFlow(payload: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("fall-back-flow", {
    body: payload,
  });

  if (error) {
    throw new Error(error.message || "Edge function call failed");
  }
  return data;
}
