import { create } from 'zustand'
import type { ChalkColor, Stroke, View } from '../lib/board'

/**
 * The blackboards (components/Blackboard.tsx): one per Matura task and per quiz
 * question, kept for the round. Each board is its history of stroke lists, so undo and redo just
 * move along it. Strokes are never changed in place, so keeping every state
 * costs only the new array.
 */

interface Board {
  /** Every state of the stroke list, oldest first. */
  history: Stroke[][]
  /** The state on screen. */
  at: number
  /** Where the board was left, so reopening it lands there. */
  view: View | null
}

/** Undo steps kept per board. */
const HISTORY_LIMIT = 100

const NEW_BOARD: Board = { history: [[]], at: 0, view: null }
/** Stable, so a selector on a board that doesn't exist yet doesn't re-render forever. */
const NO_STROKES: Stroke[] = []

export const strokesOf = (board: Board | undefined): Stroke[] => (board ? board.history[board.at] : NO_STROKES)

export const canUndo = (board: Board | undefined): boolean => (board?.at ?? 0) > 0
export const canRedo = (board: Board | undefined): boolean => (board ? board.at < board.history.length - 1 : false)

interface BoardState {
  /** Keyed "scope:id", e.g. "matura:<task id>" or "quiz:<question id>". */
  boards: Record<string, Board>
  /** Which round each scope's boards belong to. */
  rounds: Record<string, number>
  /** The task whose board is open fullscreen. */
  openFor: string | null
  tool: 'pen' | 'eraser'
  color: ChalkColor
  thick: boolean

  /**
   * A new round starts its scope ("matura", "quiz") with clean boards; the same
   * round keeps them, and the other scope's boards are left alone.
   */
  startRound: (scope: string, round: number) => void
  open: (taskId: string) => void
  close: () => void
  setTool: (tool: 'pen' | 'eraser') => void
  /** Picking a colour picks the pen too. */
  setColor: (color: ChalkColor) => void
  setThick: (thick: boolean) => void
  addStroke: (taskId: string, stroke: Stroke) => void
  clear: (taskId: string) => void
  undo: (taskId: string) => void
  redo: (taskId: string) => void
  setView: (taskId: string, view: View) => void
}

export const useBoardStore = create<BoardState>((set, get) => {
  const board = (taskId: string): Board => get().boards[taskId] ?? NEW_BOARD
  const put = (taskId: string, next: Board): void => set({ boards: { ...get().boards, [taskId]: next } })
  /** A new state of the strokes, dropping any undone ones after the current state. */
  const commit = (taskId: string, strokes: Stroke[]): void => {
    const current = board(taskId)
    const history = [...current.history.slice(0, current.at + 1), strokes].slice(-HISTORY_LIMIT)
    put(taskId, { ...current, history, at: history.length - 1 })
  }

  return {
    boards: {},
    rounds: {},
    openFor: null,
    tool: 'pen',
    color: 'white',
    thick: false,

    startRound: (scope, round) => {
      const { rounds, boards, openFor } = get()
      if (rounds[scope] === round) return
      const prefix = `${scope}:`
      set({
        rounds: { ...rounds, [scope]: round },
        boards: Object.fromEntries(Object.entries(boards).filter(([id]) => !id.startsWith(prefix))),
        openFor: openFor?.startsWith(prefix) ? null : openFor
      })
    },
    open: (taskId) => set({ openFor: taskId }),
    close: () => set({ openFor: null }),
    setTool: (tool) => set({ tool }),
    setColor: (color) => set({ color, tool: 'pen' }),
    setThick: (thick) => set({ thick }),
    addStroke: (taskId, stroke) => commit(taskId, [...strokesOf(get().boards[taskId]), stroke]),
    clear: (taskId) => {
      if (strokesOf(get().boards[taskId]).length > 0) commit(taskId, [])
    },
    undo: (taskId) => {
      const current = board(taskId)
      if (current.at > 0) put(taskId, { ...current, at: current.at - 1 })
    },
    redo: (taskId) => {
      const current = board(taskId)
      if (current.at < current.history.length - 1) put(taskId, { ...current, at: current.at + 1 })
    },
    setView: (taskId, view) => put(taskId, { ...board(taskId), view })
  }
})
