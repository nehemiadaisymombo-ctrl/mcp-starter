import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL ?? "";
const supabaseKey =
  process.env.SUPABASE_SECRET_KEY ??
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  "";

const supabase =
  supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export async function canExecuteAction(userId: string): Promise<boolean> {
  if (!supabase) {
    return true;
  }

  const { data, error } = await supabase
    .from("user_quotas")
    .select("remaining_actions, is_active")
    .eq("user_id", userId)
    .single();

  if (error || !data) {
    return false;
  }

  return Boolean(data.is_active && data.remaining_actions > 0);
}

export async function consumeOneQuota(userId: string): Promise<void> {
  if (!supabase) {
    return;
  }

  const { data, error } = await supabase
    .from("user_quotas")
    .select("remaining_actions")
    .eq("user_id", userId)
    .single();

  if (error || !data) {
    return;
  }

  const nextValue = Math.max(0, Number(data.remaining_actions) - 1);

  await supabase
    .from("user_quotas")
    .update({
      remaining_actions: nextValue,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
}
