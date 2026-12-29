import type { SupabaseClient } from '@supabase/supabase-js'
import { UsageLimitError } from './errors'

export const DAILY_COMMAND_CAP = 100
export const DAILY_SANDBOX_SECONDS_CAP = 3600

export async function consumeUsage(
  supabase: SupabaseClient,
  userId: string,
  commands: number,
  seconds: number,
): Promise<boolean> {
  if (
    !Number.isInteger(commands) ||
    !Number.isInteger(seconds) ||
    commands < 0 ||
    seconds < 0
  ) {
    throw new Error('Usage increments must be non-negative integers.')
  }

  const { data, error } = await supabase.rpc('consume_usage', {
    p_user: userId,
    p_commands: commands,
    p_seconds: seconds,
    p_max_commands: DAILY_COMMAND_CAP,
    p_max_seconds: DAILY_SANDBOX_SECONDS_CAP,
  })

  if (error) throw error
  return data === true
}

export async function requireUsage(
  supabase: SupabaseClient,
  userId: string,
  commands: number,
  seconds: number,
): Promise<void> {
  const allowed = await consumeUsage(supabase, userId, commands, seconds)
  if (!allowed) throw new UsageLimitError('Daily usage limit reached.')
}
