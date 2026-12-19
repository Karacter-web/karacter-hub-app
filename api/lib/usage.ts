import type { SupabaseClient } from '@supabase/supabase-js'

const DAILY_COMMAND_CAP = 100
const DAILY_SANDBOX_SECONDS_CAP = 3600

export type UsageRow = {
  user_id: string
  day: string
  sandbox_seconds: number
  commands: number
}

export async function checkDailyLimits(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ allowed: boolean; reason?: string }> {
  const today = new Date().toISOString().slice(0, 10)

  const { data, error } = await supabase
    .from('usage')
    .select('sandbox_seconds, commands')
    .eq('user_id', userId)
    .eq('day', today)
    .maybeSingle()

  if (error) {
    throw error
  }

  const commands = data?.commands ?? 0
  const sandboxSeconds = data?.sandbox_seconds ?? 0

  if (commands >= DAILY_COMMAND_CAP) {
    return { allowed: false, reason: 'Daily command limit reached' }
  }
  if (sandboxSeconds >= DAILY_SANDBOX_SECONDS_CAP) {
    return { allowed: false, reason: 'Daily sandbox time limit reached' }
  }

  return { allowed: true }
}

export async function recordCommand(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10)

  const { data: existing } = await supabase
    .from('usage')
    .select('commands')
    .eq('user_id', userId)
    .eq('day', today)
    .maybeSingle()

  if (existing) {
    await supabase
      .from('usage')
      .update({ commands: (existing.commands ?? 0) + 1 })
      .eq('user_id', userId)
      .eq('day', today)
  } else {
    await supabase
      .from('usage')
      .insert({ user_id: userId, day: today, sandbox_seconds: 0, commands: 1 })
  }
}

export async function recordSandboxTime(
  supabase: SupabaseClient,
  userId: string,
  seconds: number,
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10)

  const { data: existing } = await supabase
    .from('usage')
    .select('sandbox_seconds')
    .eq('user_id', userId)
    .eq('day', today)
    .maybeSingle()

  if (existing) {
    await supabase
      .from('usage')
      .update({ sandbox_seconds: (existing.sandbox_seconds ?? 0) + seconds })
      .eq('user_id', userId)
      .eq('day', today)
  } else {
    await supabase
      .from('usage')
      .insert({ user_id: userId, day: today, sandbox_seconds: seconds, commands: 0 })
  }
}
