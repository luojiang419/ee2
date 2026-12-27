import {convertFileSrc, invoke} from '@tauri-apps/api/core';
import {open} from '@tauri-apps/plugin-dialog';

export type GameBackgroundTarget = 'startup' | 'menu';
export interface GameBackgroundItem {
  target: GameBackgroundTarget;
  relativePath: string;
  available: boolean;
  customized: boolean;
  sourceName: string;
  backupAvailable: boolean;
  sha256: string;
  width: number;
  height: number;
  frameRate: number;
  duration: number;
}
export interface GameBackgroundSettings {
  gameDir: string;
  startupAnimationEnabled: boolean;
  menu: GameBackgroundItem;
  startup: GameBackgroundItem;
  tools: {ffmpegAvailable: boolean; binkEncoderAvailable: boolean; licenseAccepted: boolean; message: string};
}
export interface GameBackgroundProgress {
  target: GameBackgroundTarget | 'tools';
  stage: string;
  percent: number;
  message: string;
}
export const loadGameBackgroundSettings = () => invoke<GameBackgroundSettings>('load_game_background_settings');
export const prepareGameBackgroundTools = () => invoke<GameBackgroundSettings>('prepare_game_background_tools', {acceptRadLicense: true});
export interface VideoEdit {
  inPoint: number;
  outPoint: number;
  zoom: number;
  positionX: number;
  positionY: number;
}
export interface BackgroundVideoInfo {sourcePath: string; width: number; height: number; duration: number;}
export const applyGameBackground = (target: GameBackgroundTarget, sourcePath: string, imageDuration: number, videoEdit?: VideoEdit) =>
  invoke<GameBackgroundSettings>('apply_game_background', {target, sourcePath, imageDuration, videoEdit: videoEdit ?? null});
export const setGameStartupAnimation = (enabled: boolean) => invoke<GameBackgroundSettings>('set_game_startup_animation', {enabled});
export const inspectBackgroundVideo = (sourcePath: string) => invoke<BackgroundVideoInfo>('inspect_game_background_video', {sourcePath});
export const previewBackgroundVideoFrame = async (sourcePath: string, time: number) =>
  backgroundMediaUrl(await invoke<string>('preview_game_background_frame', {sourcePath, time}));
export const backgroundMediaUrl = (path: string) => convertFileSrc(path);
export const restoreGameBackground = (target: GameBackgroundTarget) =>
  invoke<GameBackgroundSettings>('restore_game_background', {target});
export async function pickGameBackgroundMedia(): Promise<string | null> {
  const selected = await open({title: '选择游戏背景图片或视频', multiple: false, directory: false,
    filters: [{name: '图片与视频', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'm4v', 'bik']}]});
  return typeof selected === 'string' ? selected : null;
}
export const isBackgroundImage = (value: string) => /\.(png|jpe?g|webp|bmp)$/i.test(value);
