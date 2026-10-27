export interface EditorDecision<T extends string = 'property' | 'room'> { editor: T; action: 'save' | 'discard'; }
