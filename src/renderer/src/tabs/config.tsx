import { LuBeef, LuBird, LuBookOpen, LuBrain, LuCalendarDays, LuCar, LuFlower2, LuGraduationCap, LuLightbulb, LuMapPin, LuNotebookPen, LuSettings } from 'react-icons/lu'
import type { TabId } from '../store/useNavStore'
import InterestsTab from './InterestsTab'
import BrandTab, { BirdsTab, FlowersTab } from './BrandTab'
import MeatTab from './MeatTab'
import DailySuggestionTab from './DailySuggestionTab'
import ExplanationTab from './ExplanationTab'
import GeoFindTab from './GeoFindTab'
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
  { id: 'notes', label: 'Notes', icon: <LuNotebookPen />, Component: NotesTab },
  // In More on a phone: the bar keeps its five slots.
  { id: 'geo', label: 'GeoFind', icon: <LuMapPin />, Component: GeoFindTab, inMore: true },
  { id: 'brand', label: 'Brand', icon: <LuCar />, Component: BrandTab, inMore: true },
  { id: 'meat', label: 'Meso', icon: <LuBeef />, Component: MeatTab, inMore: true },
  // Ctrl+1–9 are taken: these two have no shortcut.
  { id: 'birds', label: 'Ptice', icon: <LuBird />, Component: BirdsTab, inMore: true },
  { id: 'flowers', label: 'Rože', icon: <LuFlower2 />, Component: FlowersTab, inMore: true }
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
