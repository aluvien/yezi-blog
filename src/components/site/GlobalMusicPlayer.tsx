"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  cachedMusicAudioUrl,
  fetchMusicTracks,
  parseMusicSpec,
  qqMusicMidFromTrackKey,
  resolveMusicCover,
  type MusicTrack,
} from "@/lib/music";
import { getMusicLyrics } from "@/lib/music-lyrics";
import { lyricAt, type LyricLine } from "@/lib/lyrics";
import { emitGlobalPlaybackState, setGlobalPlayListener } from "@/lib/player-store";
import {
  clearMediaSession,
  installMediaSessionActions,
  syncMediaSessionMetadata,
  syncMediaSessionPlayback,
} from "@/lib/media-session";
import { SiteImage } from "@/components/site/SiteImage";

type APlayerInstance = import("aplayer").default;

type PanelDragState = {
  pointerId: number;
  startX: number;
  startY: number;
  startedAt: number;
  moved: boolean;
  blocked: boolean;
};

const PANEL_DISMISS_DISTANCE = 64;
const PANEL_DISMISS_FLICK_DISTANCE = 24;
const PANEL_DISMISS_FLICK_VELOCITY = 0.55;

function focusedBlogVideoFrame(): HTMLIFrameElement | null {
  const active = document.activeElement;
  return active instanceof HTMLIFrameElement && active.matches(".blog-video iframe") ? active : null;
}

function pauseYouTubeFrame(frame: HTMLIFrameElement): void {
  try {
    const targetOrigin = new URL(frame.src).origin;
    frame.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: "pauseVideo", args: [] }),
      targetOrigin,
    );
  } catch {
    // iframe 已卸载或 URL 无效时无需影响音乐播放。
  }
}

/**
 * 全局音乐播放器（左下角悬浮球 + 底部控制面板）。
 *
 * 全站唯一的 APlayer 实例常驻在此组件，挂在 SiteLayoutInner 的布局持久层
 * （`{children}` 之外），站内客户端导航时组件不卸载，音乐因此跨页面连续播放。
 * - 默认列表：后台设置 `default_music`（形如 `qqvip:xxx:playlist`），加载后作为基础列表；可单独开启随机顺序。
 * - 页面音乐：MusicInitializer 的触发卡片经 player-store 请求"追加并播放"，
 *   新曲目追加到列表末尾并立即播放，默认列表不受影响。
 * - 底部面板始终渲染（闭合时 transform 移出屏幕而非 display:none），
 *   避免 display:none 导致 APlayer 布局/音频异常。
 */
export function GlobalMusicPlayer({
  defaultMusic = "",
  defaultMusicShuffle = false,
  musicFloatEnabled = true,
  musicFloatInfoEnabled = true,
  musicPosition = "left",
  fallbackCover = "/placeholder.svg",
}: {
  defaultMusic?: string;
  defaultMusicShuffle?: boolean;
  musicFloatEnabled?: boolean;
  musicFloatInfoEnabled?: boolean;
  musicPosition?: string;
  /** 站点 Logo；歌曲没有封面时作为播放器和列表的默认唱片封面。 */
  fallbackCover?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hasTracks, setHasTracks] = useState(false);
  const [defaultMusicError, setDefaultMusicError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [currentLyric, setCurrentLyric] = useState<string | null>(null);
  const [panelDragOffset, setPanelDragOffset] = useState(0);
  const [panelDragging, setPanelDragging] = useState(false);
  const [collapseHintVisible, setCollapseHintVisible] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<APlayerInstance | null>(null);
  const currentTrackRef = useRef<MusicTrack | null>(null);
  const panelDragRef = useRef<PanelDragState | null>(null);
  const suppressPanelClickUntilRef = useRef(0);
  const collapseHintTimerRef = useRef<number | null>(null);
  const activeVideoFrameRef = useRef<HTMLIFrameElement | null>(null);
  const startDefaultPlayerRef = useRef<() => void>(() => {});
  // 默认歌单未就绪前的页面点选先入队，默认列表加载完成后再追加，保证其始终位于队列前部。
  const readyRef = useRef(false);
  const pendingRef = useRef<Array<{ tracks: MusicTrack[]; cardId?: string | null; trackKey?: string | null }>>([]);
  // 当前正在播放的触发卡片 id + 播放列表各 index 归属的卡片 id（用于面板内切歌时回显）
  const currentCardIdRef = useRef<string | null>(null);
  const ownerMapRef = useRef(new Map<number, string | null>());
  const trackIndexRef = useRef(new Map<string, number>());
  const hasDefaultPlaylist = Boolean(parseMusicSpec(defaultMusic));
  const defaultCover = resolveMusicCover("", fallbackCover);
  // 旧版本可能保存过 right；新设置不再提供右下角入口，旧值统一回退到左下角。
  const playerPosition = musicPosition === "bottom" ? "bottom" : "left";
  const shouldShowPlayer = hasTracks || hasDefaultPlaylist;
  const panelOpen = shouldShowPlayer && (open || playerPosition === "bottom");

  useEffect(
    () => () => {
      if (collapseHintTimerRef.current !== null) window.clearTimeout(collapseHintTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    let captureTimer: number | null = null;
    const captureFocusedVideo = () => {
      if (captureTimer !== null) window.clearTimeout(captureTimer);
      captureTimer = window.setTimeout(() => {
        captureTimer = null;
        const frame = focusedBlogVideoFrame();
        if (frame) activeVideoFrameRef.current = frame;
      }, 0);
    };
    // 点击跨域 iframe 时事件不会冒泡到父页面，但父窗口会失焦，借此记录刚交互的视频。
    window.addEventListener("blur", captureFocusedVideo);
    document.addEventListener("focusin", captureFocusedVideo, true);
    return () => {
      window.removeEventListener("blur", captureFocusedVideo);
      document.removeEventListener("focusin", captureFocusedVideo, true);
      if (captureTimer !== null) window.clearTimeout(captureTimer);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    // ref 在 effect 生命周期内不会变，取局部引用避免 effect cleanup 依赖过期的 ref 读取
    const ownerMap = ownerMapRef.current;
    const trackIndex = trackIndexRef.current;
    const trackMap = new Map<string, MusicTrack>();
    const lyricSourceByIndex = new Map<number, string>();
    const lyricLinesByIndex = new Map<number, LyricLine[]>();
    const lyricReadyByIndex = new Map<number, boolean>();
    const parsedDefaultSpec = parseMusicSpec(defaultMusic);
    const defaultSpec = parsedDefaultSpec
      ? { ...parsedDefaultSpec, shuffle: parsedDefaultSpec.shuffle || defaultMusicShuffle }
      : null;
    let defaultMusicLoaded = false;
    let defaultMusicLoading: Promise<void> | null = null;
    let cleanupMediaSessionActions: (() => void) | null = null;
    let cleanupAudioErrorRecovery: (() => void) | null = null;

    function updateCurrentTrack(track: MusicTrack | null): void {
      currentTrackRef.current = track;
      setCurrentTrack(track);
    }

    function trackKey(track: { key?: string; url: string; name: string; artist?: string }): string {
      return track.key?.trim() || track.url.trim() || `${track.name}\u0000${track.artist ?? ""}`;
    }

    function withDefaultCover(track: MusicTrack): MusicTrack {
      const cover = resolveMusicCover(track.cover, defaultCover);
      return cover === track.cover ? track : { ...track, cover };
    }

    /**
     * APlayer 1.10.1 会把切走时尚未完成的异步歌词永久缓存为 Loading，
     * 再切回来也不会重新请求。这里在 listswitch 同步阶段先清掉上一首，
     * 再由全站共享歌词缓存填充该 index；即使快速连续切歌，也不会串歌。
     */
    function primePlayerLyrics(player: APlayerInstance, index: number): void {
      const lrc = player.lrc;
      const audio = player.list.audios[index] as MusicTrack | undefined;
      if (!lrc || !audio) return;
      const normalized = trackMap.get(trackKey(audio));
      const source = (normalized?.lrc || audio.lrc || "").trim();
      const identity = `${trackKey(audio)}\u0000${source}`;
      if (lyricSourceByIndex.get(index) === identity
        && (!lyricReadyByIndex.get(index) || (lyricLinesByIndex.get(index)?.length ?? 0) > 0 || !source)) return;
      lyricSourceByIndex.set(index, identity);
      lyricReadyByIndex.set(index, false);
      lyricLinesByIndex.delete(index);
      lrc.parsed[index] = [[0, source ? "歌词加载中…" : "暂无歌词"]];
      if (!source) {
        lyricReadyByIndex.set(index, true);
        lyricLinesByIndex.set(index, []);
        return;
      }

      void getMusicLyrics(normalized ?? audio, source).then((lines) => {
        if (disposed || lyricSourceByIndex.get(index) !== identity) return;
        lyricLinesByIndex.set(index, lines);
        lyricReadyByIndex.set(index, true);
        lrc.parsed[index] = lines.length > 0 ? lines.map((line) => [line.time, line.text]) : [[0, "暂无歌词"]];
        if (player.list.index !== index) return;
        lrc.switch(index);
        lrc.update(Number.isFinite(player.audio.currentTime) ? player.audio.currentTime : 0);
        emitPlayerState(player, !player.paused, currentCardIdRef.current, index);
      });
    }

    function pauseCompetingMedia(player: APlayerInstance): void {
      // 同源原生媒体可以直接暂停；APlayer 的 audio 未挂到 DOM，但仍显式排除以便后续实现变化。
      document.querySelectorAll<HTMLMediaElement>("audio, video").forEach((media) => {
        if (media !== player.audio && !media.paused) media.pause();
      });

      document.querySelectorAll<HTMLIFrameElement>('.blog-video iframe[data-video-platform="youtube"]').forEach(pauseYouTubeFrame);

      const activeFrame = activeVideoFrameRef.current;
      if (!activeFrame?.isConnected) {
        activeVideoFrameRef.current = null;
        return;
      }
      if (activeFrame.dataset.videoPlatform === "bilibili") {
        // Bilibili 外链 iframe 没有父页面可调用的暂停 API；仅重载刚交互的实例来停止其媒体，
        // 不刷新其他未播放的视频，也不影响当前文章位置。
        activeFrame.src = activeFrame.src;
      }
      activeVideoFrameRef.current = null;
    }

    function decoratePlayerChrome(player: APlayerInstance): void {
      const host = hostRef.current;
      const track = player.list.audios[player.list.index];
      if (!host || !track) return;

      const title = host.querySelector<HTMLElement>(".aplayer-title");
      const author = host.querySelector<HTMLElement>(".aplayer-author");
      if (title) title.textContent = track.name;
      if (author) author.textContent = track.artist?.trim() || "未知歌手";

      const music = host.querySelector<HTMLElement>(".aplayer-music");
      const time = host.querySelector<HTMLElement>(".aplayer-time-inner");
      if (music && title && time) {
        time.childNodes.forEach((node) => {
          if (node.nodeType === 3 && node.textContent?.includes("/")) node.textContent = "/";
        });
        let heading = music.querySelector<HTMLElement>(".global-player-track-heading");
        if (!heading) {
          heading = document.createElement("span");
          heading.className = "global-player-track-heading";
          music.insertBefore(heading, title);
        }
        if (title.parentElement !== heading) heading.append(title);
        if (time.parentElement !== heading) heading.append(time);
      }

      const list = host.querySelector<HTMLElement>(".aplayer-list");
      const randomOrder = player.options.order === "random";
      const listOpen = Boolean(list && !list.classList.contains("aplayer-list-hide"));
      host.classList.toggle("is-random-order", randomOrder);
      host.classList.toggle("is-list-open", listOpen);
      host.classList.toggle("is-playing", !player.paused);

      const controls: Array<[string, string]> = [
        [".aplayer-icon-back", "上一首"],
        [".aplayer-icon-play", player.paused ? "播放" : "暂停"],
        [".aplayer-icon-forward", "下一首"],
        [".aplayer-icon-volume-down", "音量"],
        [".aplayer-icon-order", randomOrder ? "随机播放已开启" : "开启随机播放"],
        [".aplayer-icon-loop", "循环模式"],
        [".aplayer-icon-menu", listOpen ? "收起待播放列表" : "展开待播放列表"],
        [".aplayer-icon-lrc", "显示或隐藏歌词"],
      ];
      controls.forEach(([selector, label]) => {
        const control = host.querySelector<HTMLElement>(selector);
        if (!control) return;
        control.setAttribute("aria-label", label);
        control.setAttribute("title", label);
        if (control.tagName !== "BUTTON") {
          control.setAttribute("role", "button");
          control.tabIndex = 0;
          if (control.dataset.keyboardControl !== "1") {
            control.dataset.keyboardControl = "1";
            control.addEventListener("keydown", (event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              control.click();
            });
          }
        }
        if ((selector === ".aplayer-icon-order" || selector === ".aplayer-icon-menu") && control.dataset.chromeSync !== "1") {
          control.dataset.chromeSync = "1";
          control.addEventListener("click", () => queueMicrotask(() => decoratePlayerChrome(player)));
        }
      });

      const orderControl = host.querySelector<HTMLElement>(".aplayer-icon-order");
      const menuControl = host.querySelector<HTMLElement>(".aplayer-icon-menu");
      orderControl?.setAttribute("aria-pressed", String(randomOrder));
      menuControl?.setAttribute("aria-expanded", String(listOpen));

      host.querySelectorAll<HTMLLIElement>(".aplayer-list ol li").forEach((item, index) => {
        if (index === player.list.index) item.setAttribute("aria-current", "true");
        else item.removeAttribute("aria-current");
      });
    }

    function decoratePlayerList(player: APlayerInstance): void {
      const items = hostRef.current?.querySelectorAll<HTMLLIElement>(".aplayer-list ol li");
      if (!items) return;
      items.forEach((item, index) => {
        const track = player.list.audios[index];
        if (!track) return;
        let cover = item.querySelector<HTMLElement>(".global-player-list-cover");
        if (!cover) {
          cover = document.createElement("span");
          cover.className = "global-player-list-cover";
          cover.setAttribute("aria-hidden", "true");
          item.prepend(cover);
        }
        cover.textContent = track.cover ? "" : "♫";
        cover.style.backgroundImage = track.cover ? `url("${track.cover.replaceAll('"', "%22")}")` : "none";
        item.dataset.trackKey = trackKey(track);
      });
      decoratePlayerChrome(player);
    }

    function emitPlayerState(player: APlayerInstance, playing: boolean, cardId: string | null, index = player.list.index): void {
      const track = player.list.audios[index];
      const normalizedTrack = track ? trackMap.get(trackKey(track)) ?? null : null;
      if (normalizedTrack) updateCurrentTrack(normalizedTrack);
      const currentTime = Number.isFinite(player.audio.currentTime) ? player.audio.currentTime : 0;
      const lyricLines = lyricReadyByIndex.get(index) ? lyricLinesByIndex.get(index) : undefined;
      const currentLyric = lyricLines ? lyricAt(lyricLines, currentTime) || null : null;
      const floatLyric = playing
        ? currentLyric || (lyricReadyByIndex.get(index) ? "暂无歌词" : "歌词加载中…")
        : null;
      setCurrentLyric((previous) => previous === floatLyric ? previous : floatLyric);
      emitGlobalPlaybackState({
        playing,
        cardId,
        trackKey: track ? trackKey(track) : null,
        currentTime,
        lrc: normalizedTrack?.lrc || (track?.lrc ?? null),
        lyricText: currentLyric,
        trackName: normalizedTrack?.name || track?.name || null,
        trackArtist: normalizedTrack?.artist || track?.artist || null,
      });
    }

    function addUniqueTracks(tracks: MusicTrack[], owner: string | null): void {
      const player = playerRef.current;
      if (!player || tracks.length === 0) return;
      const uniqueTracks: MusicTrack[] = [];
      for (const incomingTrack of tracks) {
        const track = withDefaultCover(incomingTrack);
        const key = trackKey(track);
        const existingIndex = trackIndex.get(key);
        if (existingIndex !== undefined) {
          ownerMap.set(existingIndex, owner);
          continue;
        }
        trackMap.set(key, track);
        const index = player.list.audios.length + uniqueTracks.length;
        trackIndex.set(key, index);
        ownerMap.set(index, owner);
        uniqueTracks.push(track);
      }
      if (uniqueTracks.length > 0) {
        player.list.add(uniqueTracks);
        decoratePlayerList(player);
        setHasTracks(true);
        if (!currentTrackRef.current) updateCurrentTrack(uniqueTracks[0]);
      }
    }

    async function loadDefaultMusic(): Promise<void> {
      if (!defaultSpec || defaultMusicLoaded) return;
      if (defaultMusicLoading) return defaultMusicLoading;
      defaultMusicLoading = (async () => {
        try {
          const tracks = await fetchMusicTracks(defaultSpec);
          if (disposed) return;
          addUniqueTracks(tracks, null);
          defaultMusicLoaded = true;
          setDefaultMusicError("");
        } catch (error) {
          if (!disposed) setDefaultMusicError(error instanceof Error ? error.message : "默认歌单加载失败");
        } finally {
          defaultMusicLoading = null;
        }
      })();
      return defaultMusicLoading;
    }

    function appendAndPlay(tracks: MusicTrack[], cardId: string | null, preferredTrackKey: string | null = null) {
      const player = playerRef.current;
      if (!player || tracks.length === 0) return;
      currentCardIdRef.current = cardId;
      let targetIndex: number | null = null;
      const uniqueTracks: MusicTrack[] = [];
      for (const incomingTrack of tracks) {
        const track = withDefaultCover(incomingTrack);
        const key = trackKey(track);
        const existingIndex = trackIndex.get(key);
        if (existingIndex !== undefined) {
          ownerMap.set(existingIndex, cardId);
          if (preferredTrackKey && key === preferredTrackKey) targetIndex = existingIndex;
          else if (targetIndex === null) targetIndex = existingIndex;
          continue;
        }
        trackMap.set(key, track);
        const index = player.list.audios.length + uniqueTracks.length;
        trackIndex.set(key, index);
        ownerMap.set(index, cardId);
        uniqueTracks.push(track);
        if (preferredTrackKey && key === preferredTrackKey) targetIndex = index;
        else if (targetIndex === null) targetIndex = index;
      }
      if (uniqueTracks.length > 0) {
        player.list.add(uniqueTracks);
        decoratePlayerList(player);
        setHasTracks(true);
      }
      if (targetIndex === null) return;
      try {
        player.list.switch(targetIndex);
      } catch {
        // APlayer 对空列表 switch 可能抛错，忽略即可
      }
      player.play();
      setHasTracks(true);
      setPlaying(true);
      emitPlayerState(player, true, cardId, targetIndex);
    }

    function toggleOrAppendAndPlay(tracks: MusicTrack[], cardId: string | null, preferredTrackKey: string | null = null) {
      const player = playerRef.current;
      if (!player || tracks.length === 0) return;
      // 同一张文章音乐卡片再次点击时只切换暂停/继续，不重新切回第一首。
      const currentAudio = player.list.index >= 0 ? player.list.audios[player.list.index] : null;
      const currentKey = currentAudio ? trackKey(currentAudio) : null;
      const shouldToggle = cardId !== null && currentCardIdRef.current === cardId && (!preferredTrackKey || currentKey === preferredTrackKey);
      if (shouldToggle) {
        if (player.paused) {
          player.play();
          setHasTracks(true);
          setPlaying(true);
          emitPlayerState(player, true, cardId);
        } else {
          player.pause();
        }
        return;
      }
      appendAndPlay(tracks, cardId, preferredTrackKey);
    }

    async function boot() {
      try {
        const mod = await import("./aplayer-runtime");
        if (disposed || !hostRef.current) return;
        const APlayer = mod.default;
        const defaultRandom = Boolean(defaultSpec && defaultSpec.type !== "song" && defaultSpec.shuffle);
        const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#c25f3d";
        const player = new APlayer({
          container: hostRef.current,
          audio: [],
          listFolded: false,
          // QQ 适配器返回歌词地址，统一由本站歌词加载逻辑提供给 APlayer。
          lrcType: 3,
          autoplay: false,
          order: defaultRandom ? "random" : "list",
          loop: "all",
          theme: accent,
        });
        playerRef.current = player;
        cleanupMediaSessionActions = installMediaSessionActions(player);
        // APlayer 通过媒体元数据补齐时长，供统一播放状态展示。
        player.on("durationchange", () => {
          const track = player.list.audios[player.list.index] as MusicTrack | undefined;
          const duration = Number(player.audio.duration);
          if (!track || !Number.isFinite(duration) || duration <= 0) return;
          track.duration = duration;
          const normalized = trackMap.get(trackKey(track));
          if (normalized) normalized.duration = duration;
          syncMediaSessionPlayback(player.audio, !player.paused);
        });
        player.on("play", () => {
          pauseCompetingMedia(player);
          setPlaying(true);
          decoratePlayerChrome(player);
          emitPlayerState(player, true, currentCardIdRef.current);
          syncMediaSessionPlayback(player.audio, true);
        });
        player.on("pause", () => {
          window.setTimeout(() => {
            const frame = focusedBlogVideoFrame();
            if (frame) activeVideoFrameRef.current = frame;
          }, 0);
          setPlaying(false);
          decoratePlayerChrome(player);
          emitPlayerState(player, false, currentCardIdRef.current);
          syncMediaSessionPlayback(player.audio, false);
        });
        player.on("ended", () => {
          setPlaying(false);
          currentCardIdRef.current = null;
          emitPlayerState(player, false, null);
          syncMediaSessionPlayback(player.audio, false);
        });
        player.on("timeupdate", () => {
          emitPlayerState(player, !player.paused, currentCardIdRef.current);
          syncMediaSessionPlayback(player.audio, !player.paused);
        });
        // 面板内手动切歌：按当前 index 找到归属卡片，回显"正在播放"
        player.on("listswitch", (event) => {
          const index = typeof event?.index === "number" ? event.index : null;
          const cardId = index === null ? null : (ownerMap.get(index) ?? null);
          currentCardIdRef.current = cardId;
          if (index !== null) primePlayerLyrics(player, index);
          // APlayer 在触发 listswitch 后才更新标题、歌手和高亮，放到微任务中统一修正展示。
          queueMicrotask(() => {
            decoratePlayerChrome(player);
            emitPlayerState(player, !player.paused, cardId, index ?? player.list.index);
            const track = player.list.audios[index ?? player.list.index] as MusicTrack | undefined;
            if (track) syncMediaSessionMetadata(trackMap.get(trackKey(track)) ?? track);
            syncMediaSessionPlayback(player.audio, !player.paused);
          });
        });
        /**
         * QQ 的播放地址是短时效签名地址：服务端解析成功后，浏览器仍可能在 CDN 处被拒绝
         * （地址刚好过期，或 CDN 重新校验访客来源）。服务端降级只覆盖“解析这一步失败”，
         * 覆盖不到这里，所以在媒体元素报错时换用本站降级副本继续播放。
         * 副本不存在时 type=audio 返回 404，播放器照常表现为无法播放。
         */
        const recoverFromCachedAudio = (): void => {
          if (disposed) return;
          const index = player.list.index;
          const track = player.list.audios[index] as MusicTrack | undefined;
          if (!track) return;
          const mid = qqMusicMidFromTrackKey(track.key);
          if (!mid) return;
          const fallbackUrl = cachedMusicAudioUrl(mid);
          // 降级副本本身也失败时必须停手，否则会在 error 事件上无限重试。
          if (track.url === fallbackUrl) return;

          const position = Number.isFinite(player.audio.currentTime) ? player.audio.currentTime : 0;
          const wasPlaying = !player.paused;
          track.url = fallbackUrl;
          const normalized = trackMap.get(trackKey(track));
          if (normalized) normalized.url = fallbackUrl;

          const restorePosition = (): void => {
            player.audio.removeEventListener("loadedmetadata", restorePosition);
            if (position <= 0) return;
            try {
              player.audio.currentTime = position;
            } catch {
              // 少数容器在元数据就绪前拒绝设置进度，从头播放即可。
            }
          };
          player.audio.addEventListener("loadedmetadata", restorePosition);
          player.audio.src = fallbackUrl;
          player.audio.load();
          if (wasPlaying) void player.audio.play().catch(() => undefined);
        };
        player.audio.addEventListener("error", recoverFromCachedAudio);
        cleanupAudioErrorRecovery = () => player.audio.removeEventListener("error", recoverFromCachedAudio);

      } catch {
        // APlayer 初始化异常时降级为"仅静默"：播放器不可用但页面不受影响。
        if (disposed) return;
      }
      readyRef.current = true;
      for (const batch of pendingRef.current) appendAndPlay(batch.tracks, batch.cardId ?? null, batch.trackKey ?? null);
      pendingRef.current = [];
    }

    let bootPromise: Promise<void> | null = null;
    const ensureBoot = (): void => {
      if (bootPromise) return;
      bootPromise = boot();
    };
    startDefaultPlayerRef.current = () => {
      ensureBoot();
      void bootPromise?.then(loadDefaultMusic);
    };

    unlisten = setGlobalPlayListener(({ tracks, cardId, trackKey: preferredTrackKey }) => {
      ensureBoot();
      if (!readyRef.current) {
        pendingRef.current.push({ tracks, cardId, trackKey: preferredTrackKey });
        return;
      }
      toggleOrAppendAndPlay(tracks, cardId ?? null, preferredTrackKey ?? null);
    });
    return () => {
      disposed = true;
      unlisten?.();
      cleanupAudioErrorRecovery?.();
      cleanupAudioErrorRecovery = null;
      cleanupMediaSessionActions?.();
      cleanupMediaSessionActions = null;
      clearMediaSession();
      try {
        playerRef.current?.destroy();
      } catch {
        /* noop */
      }
      playerRef.current = null;
      readyRef.current = false;
      pendingRef.current = [];
      ownerMap.clear();
      trackIndex.clear();
      trackMap.clear();
      lyricSourceByIndex.clear();
      lyricLinesByIndex.clear();
      lyricReadyByIndex.clear();
      currentTrackRef.current = null;
      startDefaultPlayerRef.current = () => {};
      setCurrentLyric(null);
      emitGlobalPlaybackState({
        playing: false,
        cardId: null,
        trackKey: null,
        currentTime: 0,
        lrc: null,
        lyricText: null,
        trackName: null,
        trackArtist: null,
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function minimizePlayer(): void {
    // 最小化只收起面板，不暂停或清空播放列表；音乐应继续在后台播放。
    if (collapseHintTimerRef.current !== null) window.clearTimeout(collapseHintTimerRef.current);
    collapseHintTimerRef.current = null;
    setCollapseHintVisible(false);
    panelDragRef.current = null;
    setPanelDragging(false);
    setPanelDragOffset(0);
    setOpen(false);
  }

  function revealCollapseHint(): void {
    if (playerPosition === "bottom") return;
    setCollapseHintVisible(true);
    if (collapseHintTimerRef.current !== null) window.clearTimeout(collapseHintTimerRef.current);
    collapseHintTimerRef.current = window.setTimeout(() => {
      collapseHintTimerRef.current = null;
      setCollapseHintVisible(false);
    }, 2000);
  }

  function startPanelDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!panelOpen || playerPosition === "bottom" || !event.isPrimary || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const collapseHandle = target?.closest(".global-player-collapse");
    const playerDragArea = target?.closest(".aplayer-music, .aplayer-lrc");
    // 不再把整个 .aplayer-body 作为下滑收起区域：APlayer 的 SVG、按钮和
    // 控制栏会在不同版本中改变嵌套层级，父级 pointer capture 可能抢走首击。
    // 下滑收起只由顶部把手及纯展示的歌名/歌词区触发。
    if (!collapseHandle && !playerDragArea) return;
    if (
      !collapseHandle &&
      target?.closest(".aplayer-controller, .aplayer-icon, .aplayer-button, .aplayer-list, button, a, input, select, textarea, [role='button']")
    ) {
      return;
    }
    revealCollapseHint();
    panelDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: performance.now(),
      moved: false,
      blocked: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePanelDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = panelDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.blocked) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.max(10, Math.abs(deltaY) * 1.15)) {
      drag.blocked = true;
      return;
    }
    if (deltaY <= 4) return;
    drag.moved = true;
    setPanelDragging(true);
    setPanelDragOffset(Math.min(deltaY, 260));
    event.preventDefault();
  }

  function finishPanelDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = panelDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = Math.max(0, event.clientY - drag.startY);
    const elapsed = Math.max(1, performance.now() - drag.startedAt);
    const velocity = distance / elapsed;
    const shouldDismiss =
      !drag.blocked &&
      (distance >= PANEL_DISMISS_DISTANCE ||
        (distance >= PANEL_DISMISS_FLICK_DISTANCE && velocity >= PANEL_DISMISS_FLICK_VELOCITY));

    if (drag.moved) suppressPanelClickUntilRef.current = Date.now() + 350;
    panelDragRef.current = null;
    setPanelDragging(false);
    if (shouldDismiss) minimizePlayer();
    else setPanelDragOffset(0);
  }

  function cancelPanelDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    if (panelDragRef.current?.pointerId !== event.pointerId) return;
    panelDragRef.current = null;
    setPanelDragging(false);
    setPanelDragOffset(0);
  }

  function suppressClickAfterPanelDrag(event: ReactMouseEvent<HTMLDivElement>): void {
    if (Date.now() >= suppressPanelClickUntilRef.current) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function handleCollapsePointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    // 最小化按钮位于可下拉区域内，但它本身必须优先作为按钮处理，不能被
    // 面板的 pointer capture 抢走，否则桌面端鼠标点击会只触发拖拽逻辑。
    event.stopPropagation();
    revealCollapseHint();
  }

  function handleCollapseClick(event: ReactMouseEvent<HTMLButtonElement>): void {
    event.stopPropagation();
    minimizePlayer();
  }

  const panelStyle = { "--player-drag-y": `${panelDragOffset}px` } as CSSProperties;
  const showFloatInfo = musicFloatInfoEnabled && playerPosition === "left" && playing && Boolean(currentTrack);

  return (
    <>
      {/* 没有后台默认歌单时，收起临时播放面板后隐藏悬浮球；有默认歌单则始终保留入口。 */}
      {musicFloatEnabled && playerPosition !== "bottom" && shouldShowPlayer && (
        <button
          type="button"
          className={`global-player-float ${open ? "is-open" : ""} ${playing ? "is-playing" : ""} ${showFloatInfo ? "has-info" : ""}`}
          aria-label={open ? "收起播放器" : currentTrack ? `${playing ? "正在播放" : "播放"}：${currentTrack.name}` : "展开播放器"}
          title={open ? "收起播放器" : currentTrack?.name || "展开播放器"}
          aria-expanded={panelOpen}
          onClick={() => {
            if (hasDefaultPlaylist && !hasTracks) startDefaultPlayerRef.current();
            setOpen((value) => !value);
          }}
        >
          <SiteImage src={currentTrack?.cover || defaultCover} alt="" width={46} height={46} className="global-player-float-cover object-cover" />
          {showFloatInfo && (
            <span className="global-player-float-info" aria-hidden="true">
              <span className="global-player-float-title">{currentTrack?.name}</span>
              <span className="global-player-float-lyric">{currentLyric || "歌词加载中…"}</span>
            </span>
          )}
        </button>
      )}

      {/* 底部面板：常驻 DOM，闭合时移出屏幕 */}
      <div
        className={`global-player-panel ${panelOpen ? "is-open" : ""} ${panelDragging ? "is-dragging" : ""} ${collapseHintVisible ? "show-collapse" : ""}`}
        style={panelStyle}
        role="region"
        aria-label="音乐播放器"
        onPointerDown={startPanelDrag}
        onPointerMove={movePanelDrag}
        onPointerUp={finishPanelDrag}
        onPointerCancel={cancelPanelDrag}
        onClickCapture={suppressClickAfterPanelDrag}
      >
        {open && playerPosition !== "bottom" && (
          <button type="button" className="global-player-collapse" aria-label="最小化播放器" title="最小化播放器" onPointerDown={handleCollapsePointerDown} onClick={handleCollapseClick}>
            <span className="global-player-collapse-handle" aria-hidden="true" />
          </button>
        )}
        <div className="global-player-host">
          <div ref={hostRef} className={`aplayer-host ${defaultMusicError && !hasTracks ? "hidden" : ""}`} />
          {hasDefaultPlaylist && !hasTracks && !defaultMusicError && (
            <button type="button" className="px-4 py-4 text-sm text-muted hover:text-foreground" onClick={() => startDefaultPlayerRef.current()}>
              加载默认歌单
            </button>
          )}
          {defaultMusicError && !hasTracks && (
            <div className="px-4 py-4 text-sm text-muted" role="alert">
              <p className="font-medium text-foreground">默认歌单暂时无法播放</p>
              <p className="mt-1 text-xs leading-5">{defaultMusicError}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
