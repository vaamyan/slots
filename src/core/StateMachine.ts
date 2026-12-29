export type GameState =
  | 'IDLE'
  | 'SPINNING'
  | 'STOPPING'
  | 'STRIKER_FEATURE'
  | 'EVALUATING'
  | 'BONUS'
  | 'GAMBLE';

export type StateChangeListener = (next: GameState, previous: GameState) => void;

const VALID_TRANSITIONS: Readonly<Record<GameState, readonly GameState[]>> = {
  IDLE: ['SPINNING', 'BONUS', 'GAMBLE'],
  SPINNING: ['STOPPING', 'IDLE'],
  STOPPING: ['STRIKER_FEATURE', 'EVALUATING'],
  STRIKER_FEATURE: ['EVALUATING'],
  EVALUATING: ['BONUS', 'IDLE'],
  BONUS: ['IDLE'],
  GAMBLE: ['IDLE'],
};

export class StateMachine {
  private currentState: GameState = 'IDLE';
  private readonly listeners = new Set<StateChangeListener>();

  public get state(): GameState {
    return this.currentState;
  }

  public is(state: GameState): boolean {
    return this.currentState === state;
  }

  public canTransition(next: GameState): boolean {
    return VALID_TRANSITIONS[this.currentState].includes(next);
  }

  public transition(next: GameState): void {
    if (!this.canTransition(next)) {
      throw new Error(`Invalid transition: ${this.currentState} -> ${next}`);
    }

    const previous = this.currentState;
    this.currentState = next;

    for (const listener of this.listeners) {
      listener(next, previous);
    }
  }

  public subscribe(listener: StateChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
