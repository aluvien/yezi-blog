import { checkLoginQr, getLoginQr, getPlayUrl, lyric, search } from "@sansenjian/qq-music-api/sdk";
import { getUserCollectedSongLists, getUserPlaylists, songListDetail } from "@sansenjian/qq-music-api/services";
import { nativeQQMusicPlay } from "@/lib/qq-music-native-login";
import { getQQMusicSession, type QQMusicSession } from "@/lib/qq-music-session";

function requestOptions(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000);
  return { timeout: 12_000, signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
}

async function responseBody(request: ReturnType<typeof getLoginQr>) {
  const { status, body } = await request;
  if (status < 200 || status >= 300) throw new Error(`QQ 音乐服务错误（${status}）`);
  return body;
}

// Import the SDK functions only. The package's HTTP server has a separate entry point.
export const qqMusic = {
  async play(mid: string, signal?: AbortSignal) {
    const session = getQQMusicSession();
    if (session?.nativeAuth) return { data: await nativeQQMusicPlay(session.nativeAuth, mid, "320", signal) };
    return responseBody(getPlayUrl({ songmid: mid, quality: "320", cookie: session?.cookie, option: requestOptions(signal) }));
  },
  lyric(mid: string, signal?: AbortSignal) {
    return responseBody(lyric({ songmid: mid, isFormat: true, cookie: getQQMusicSession()?.cookie, option: requestOptions(signal) }));
  },
  async songInfo(mid: string, signal?: AbortSignal) {
    const response = await fetch("https://u.y.qq.com/cgi-bin/musicu.fcg", {
      method: "POST", cache: "no-store", signal: requestOptions(signal).signal,
      headers: { "content-type": "application/json", referer: "https://y.qq.com/" },
      body: JSON.stringify({
        comm: { ct: 24, cv: 0 },
        songinfo: { module: "music.pf_song_detail_svr", method: "get_song_detail_yqq", param: { song_mid: mid, song_type: 0 } },
      }),
    });
    if (!response.ok) throw new Error(`QQ 音乐服务错误（${response.status}）`);
    const payload = await response.json();
    return payload?.songinfo?.data?.track_info ?? {};
  },
  playlist(disstid: string, signal?: AbortSignal) {
    return responseBody(songListDetail({ params: { disstid }, option: requestOptions(signal) }));
  },
  search(key: string, limit: number) {
    return responseBody(search({ key, limit, option: requestOptions() }));
  },
  createdPlaylists(session: QQMusicSession) {
    return responseBody(getUserPlaylists({ uin: session.uin, cookie: session.cookie, offset: 0, limit: 100 }));
  },
  collectedPlaylists(session: QQMusicSession) {
    return responseBody(getUserCollectedSongLists({ uin: session.uin, cookie: session.cookie, page: 1, limit: 100 }));
  },
  loginQr() {
    return responseBody(getLoginQr());
  },
  pollQr(qrsig: string, ptqrtoken: string) {
    return responseBody(checkLoginQr({ qrsig, ptqrtoken }));
  },
};
