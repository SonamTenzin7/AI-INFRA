import { useAppStore } from '../store/useAppStore'

/** Left edge of the free area between the left panel (wider on the Learn tab) and the inspector. */
export function useLeftInset() {
  return useAppStore((s) => (s.leftTab === 'learn' ? 444 : 312))
}
