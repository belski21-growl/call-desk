import { Call } from '../calls/schema.js';
import { ResolutionResult, ResolutionStatus } from '../calls/resolution.js';

export interface CallWithResolution extends Call {
  resolution?: ResolutionResult;
}

export interface ScoreboardStats {
  total: number;
  correct: number;
  incorrect: number;
  push: number;
  open: number;
  void: number;
  winRate: number;
  perStock: Record<string, { correct: number; incorrect: number; push: number; total: number }>;
  streak: { current: number; type: 'WIN' | 'LOSS' | 'NONE'; longest: number };
}

export function calculateScoreboard(calls: CallWithResolution[]): ScoreboardStats {
  const resolvedCalls = calls.filter(c => c.resolution && 
    ['CORRECT', 'INCORRECT', 'PUSH'].includes(c.resolution!.status));
  
  const correct = resolvedCalls.filter(c => c.resolution!.status === 'CORRECT').length;
  const incorrect = resolvedCalls.filter(c => c.resolution!.status === 'INCORRECT').length;
  const push = resolvedCalls.filter(c => c.resolution!.status === 'PUSH').length;
  const open = calls.filter(c => !c.resolution || c.resolution!.status === 'OPEN').length;
  const voided = calls.filter(c => c.resolution?.status === 'VOID').length;
  
  const totalResolved = correct + incorrect + push;
  const winRate = totalResolved > 0 ? correct / (correct + incorrect) : 0;
  
  const perStock: Record<string, { correct: number; incorrect: number; push: number; total: number }> = {};
  
  for (const call of resolvedCalls) {
    if (!perStock[call.ticker]) {
      perStock[call.ticker] = { correct: 0, incorrect: 0, push: 0, total: 0 };
    }
    const stat = perStock[call.ticker]!;
    stat.total++;
    if (call.resolution!.status === 'CORRECT') stat.correct++;
    else if (call.resolution!.status === 'INCORRECT') stat.incorrect++;
    else if (call.resolution!.status === 'PUSH') stat.push++;
  }
  
  let currentStreak = 0;
  let streakType: 'WIN' | 'LOSS' | 'NONE' = 'NONE';
  let longestStreak = 0;
  let tempStreak = 0;
  let tempType: 'WIN' | 'LOSS' | 'NONE' = 'NONE';
  
  const sortedResolved = [...resolvedCalls].sort((a, b) => 
    new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime()
  );
  
  for (const call of sortedResolved) {
    const status = call.resolution!.status;
    
    if (status === 'CORRECT') {
      if (tempType === 'WIN') {
        tempStreak++;
      } else {
        tempStreak = 1;
        tempType = 'WIN';
      }
    } else if (status === 'INCORRECT') {
      if (tempType === 'LOSS') {
        tempStreak++;
      } else {
        tempStreak = 1;
        tempType = 'LOSS';
      }
    } else {
      tempStreak = 0;
      tempType = 'NONE';
    }
    
    if (tempStreak > longestStreak) {
      longestStreak = tempStreak;
    }
  }
  
  for (let i = sortedResolved.length - 1; i >= 0; i--) {
    const entry = sortedResolved[i];
    if (!entry || !entry.resolution) break;
    const status = entry.resolution.status;
    if (status === 'CORRECT') {
      if (streakType === 'WIN' || streakType === 'NONE') {
        currentStreak++;
        streakType = 'WIN';
      } else {
        break;
      }
    } else if (status === 'INCORRECT') {
      if (streakType === 'LOSS' || streakType === 'NONE') {
        currentStreak++;
        streakType = 'LOSS';
      } else {
        break;
      }
    } else {
      break;
    }
  }
  
  return {
    total: calls.length,
    correct,
    incorrect,
    push,
    open,
    void: voided,
    winRate,
    perStock,
    streak: { current: currentStreak, type: streakType, longest: longestStreak }
  };
}
