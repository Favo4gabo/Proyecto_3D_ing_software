import type { GestureTutorialStep } from '../shared/types'

export interface PracticeStepDefinition {
  id: GestureTutorialStep
  icon: 'target' | 'move' | 'rotate' | 'explode' | 'cut' | 'reset'
}

export const PRACTICE_STEPS: readonly PracticeStepDefinition[] = [
  { id: 'apuntar', icon: 'target' },
  { id: 'pinza', icon: 'move' },
  { id: 'rotar', icon: 'rotate' },
  { id: 'despiece', icon: 'explode' },
  { id: 'corte', icon: 'cut' },
  { id: 'restablecer', icon: 'reset' }
]

export const PRACTICE_CONFIRM_MS = 420
export const PRACTICE_AUTO_ADVANCE_MS = 850
