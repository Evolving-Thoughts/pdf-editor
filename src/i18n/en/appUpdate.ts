import type { Dict } from '../dict'

export const appUpdate: Dict['appUpdate'] = {
  ready: 'New version ready',
  reload: 'Reload',
  reloadTip: 'Loads the new version. If something is not saved, you are asked first.',
  offline: {
    installing: 'Setting the app up for use without internet …',
    ready: 'The app also works without internet on this device.',
    failed: 'The app is not set up for use without internet yet. With a connection everything works as usual.',
    retry: 'Try again',
  },
}
