import { LuBookOpen, LuBrain, LuCalendarDays, LuGraduationCap, LuLightbulb, LuNotebookPen, LuSettings } from 'react-icons/lu'
import type { TabId } from '../store/useNavStore'
import InterestsTab from './InterestsTab'
import DailySuggestionTab from './DailySuggestionTab'
import ExplanationTab from './ExplanationTab'
import MaturaTab from './MaturaTab'
import NotesTab from './NotesTab'
import QuestionGeneratorTab from './QuestionGeneratorTab'
import SettingsTab from './SettingsTab'

export interface TabDef {
  id: TabId
  /** Shown in the rail; also the accessible name, since a narrow window folds the rail to icons. */
  label: string
  icon: React.ReactNode
  Component: () => React.JSX.Element
  /** On a phone: behind the bar's More button rather than in the bar itself. */
  inMore?: boolean
}

/** One list, read by both the rail and the content area, so they can't drift. */
export const TABS: TabDef[] = [
  { id: 'interests', label: 'Interests', icon: <LuLightbulb />, Component: InterestsTab, inMore: true },
  { id: 'daily', label: 'Daily', icon: <LuCalendarDays />, Component: DailySuggestionTab },
  // Right after Daily: it only ever shows a suggestion sent from there.
  { id: 'explain', label: 'Explanation', icon: <LuBookOpen />, Component: ExplanationTab, inMore: true },
  { id: 'questions', label: 'Quiz', icon: <LuBrain />, Component: QuestionGeneratorTab },
  { id: 'matura', label: 'Matura', icon: <LuGraduationCap />, Component: MaturaTab },
  { id: 'notes', label: 'Notes', icon: <LuNotebookPen />, Component: NotesTab }
]

/** Opened from the gear at the bottom of the rail rather than from the tab list. */
export const SETTINGS_TAB: TabDef = {
  id: 'settings',
  label: 'Settings',
  icon: <LuSettings />,
  Component: SettingsTab
}

/** Every panel the content area can show. */
export const PANELS: TabDef[] = [...TABS, SETTINGS_TAB]
