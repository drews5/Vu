import { createContext, useContext } from 'react';
import { readPracticeData, type PracticeData } from '../memberHub/api';
import { readMemberSession } from '../memberHub/session';
import { readSetting, saveSetting } from './catalog';
import { createPracticeSync } from './practiceSync';

type Settings = {
  read: typeof readSetting;
  save: typeof saveSetting;
  sync?: ReturnType<typeof createPracticeSync>['sync'];
};

export const PracticeSettings = createContext<Settings>({ read: readSetting, save: saveSetting });
export const usePracticeSettings = () => useContext(PracticeSettings);

export function createPracticeSettings(token: string, profile: PracticeData, fallback = false) {
  return createPracticeSync(profile, changes => readPracticeData(token, changes), () => readMemberSession() === token, fallback);
}
