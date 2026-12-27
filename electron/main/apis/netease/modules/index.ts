/** 注册业务模块，供公共请求入口按名称路由 */

import type { NeteaseModule } from "../core/types";

import captcha_sent from "./captcha_sent";
import captcha_verify from "./captcha_verify";
import login from "./login";
import login_cellphone from "./login_cellphone";
import login_qr_check from "./login_qr_check";
import login_qr_create from "./login_qr_create";
import login_qr_key from "./login_qr_key";
import login_refresh from "./login_refresh";
import login_status from "./login_status";
import logout from "./logout";
import register_anonimous from "./register_anonimous";

import user_account from "./user_account";
import user_cloud from "./user_cloud";
import user_cloud_del from "./user_cloud_del";
import cloud_match from "./cloud_match";
import cloud_upload_check from "./cloud_upload_check";
import cloud_nos_token from "./cloud_nos_token";
import cloud_upload_info from "./cloud_upload_info";
import cloud_pub from "./cloud_pub";
import cloud_upload_check_v2 from "./cloud_upload_check_v2";
import cloud_song_import from "./cloud_song_import";
import user_detail from "./user_detail";
import user_detail_new from "./user_detail_new";
import user_followeds from "./user_followeds";
import user_follows from "./user_follows";
import user_level from "./user_level";
import user_playlist from "./user_playlist";
import user_record from "./user_record";
import record_recent_song from "./record_recent_song";
import user_subcount from "./user_subcount";
import deviceinfo_center_upload from "./deviceinfo_center_upload";

import cloudsearch from "./cloudsearch";
import search from "./search";
import search_default from "./search_default";
import search_match from "./search_match";
import search_multimatch from "./search_multimatch";
import search_suggest from "./search_suggest";
import search_suggest_pc from "./search_suggest_pc";
import audio_match from "./audio_match";

import lyric from "./lyric";
import lyric_new from "./lyric_new";
import cloud_lyric_get from "./cloud_lyric_get";

import comment_music from "./comment_music";
import comment_floor from "./comment_floor";
import comment_like from "./comment_like";
import comment_action from "./comment_action";

import song_detail from "./song_detail";
import song_url from "./song_url";
import song_download_url from "./song_download_url";
import song_simi_get from "./song_simi_get";
import song_simi_songs from "./song_simi_songs";
import song_simi_playlist from "./song_simi_playlist";
import song_wiki_info from "./song_wiki_info";
import song_dynamic_cover from "./song_dynamic_cover";
import smart_sound_get from "./smart_sound_get";
import song_diy_sound_param from "./song_diy_sound_param";
import playmode_intelligence from "./playmode_intelligence";
import personal_fm from "./personal_fm";
import personal_fm_modes from "./personal_fm_modes";
import fm_trash from "./fm_trash";
import fm_skip from "./fm_skip";
import scrobble from "./scrobble";
import scrobble_v1 from "./scrobble_v1";

import recommend_songs from "./recommend_songs";
import recommend_songs_history from "./recommend_songs_history";
import recommend_songs_history_detail from "./recommend_songs_history_detail";
import personalized from "./personalized";
import recommend_resource from "./recommend_resource";
import top_artists from "./top_artists";
import album_new from "./album_new";
import toplist_detail from "./toplist_detail";
import playlist_highquality_tags from "./playlist_highquality_tags";
import playlist_highquality_list from "./playlist_highquality_list";

import playlist_detail from "./playlist_detail";
import playlist_create from "./playlist_create";
import playlist_delete from "./playlist_delete";
import playlist_tracks from "./playlist_tracks";
import playlist_subscribe from "./playlist_subscribe";
import playlist_name_update from "./playlist_name_update";
import playlist_desc_update from "./playlist_desc_update";
import playlist_order_update from "./playlist_order_update";
import likelist from "./likelist";
import song_like from "./song_like";

import album from "./album";
import album_sub from "./album_sub";

import artists from "./artists";
import artist_album from "./artist_album";
import artist_songs from "./artist_songs";

import album_sublist from "./album_sublist";
import artist_sub from "./artist_sub";
import artist_sublist from "./artist_sublist";
import { togetherModules } from "./listen_together";
import { multiTogetherModules } from "./listen_together_multi";
import { followListenModules } from "./follow_listen";
import { privateMessageModules } from "./private_message";
import { playRecordModules } from "./play_record_manage";
import { relayModules } from "./play_relay";

export const modules: Record<string, NeteaseModule> = {
  captcha_sent,
  captcha_verify,
  login,
  login_cellphone,
  login_qr_check,
  login_qr_create,
  login_qr_key,
  login_refresh,
  login_status,
  logout,
  register_anonimous,

  user_account,
  user_cloud,
  user_cloud_del,
  cloud_match,
  cloud_upload_check,
  cloud_nos_token,
  cloud_upload_info,
  cloud_pub,
  cloud_upload_check_v2,
  cloud_song_import,
  user_detail,
  user_detail_new,
  user_followeds,
  user_follows,
  user_level,
  user_playlist,
  user_record,
  record_recent_song,
  user_subcount,
  deviceinfo_center_upload,

  cloudsearch,
  search,
  search_default,
  search_match,
  search_multimatch,
  search_suggest,
  search_suggest_pc,
  audio_match,

  lyric,
  lyric_new,
  cloud_lyric_get,

  comment_music,
  comment_floor,
  comment_like,
  comment_action,

  song_detail,
  song_url,
  song_url_v1: song_url,
  song_download_url,
  song_simi_get,
  song_simi_songs,
  song_simi_playlist,
  song_wiki_info,
  song_dynamic_cover,
  smart_sound_get,
  song_diy_sound_param,
  playmode_intelligence,
  personal_fm,
  personal_fm_mode: personal_fm,
  personal_fm_modes,
  fm_trash,
  fm_skip,
  scrobble,
  scrobble_v1,

  recommend_songs,
  recommend_songs_history,
  recommend_songs_history_detail,
  personalized,
  recommend_resource,
  top_artists,
  album_new,
  toplist_detail,
  playlist_highquality_tags,
  playlist_highquality_list,

  playlist_detail,
  playlist_create,
  playlist_delete,
  playlist_tracks,
  playlist_subscribe,
  playlist_name_update,
  playlist_desc_update,
  playlist_order_update,
  likelist,
  song_like,

  album,
  album_sub,

  artists,
  artist_album,
  artist_songs,

  album_sublist,
  artist_sub,
  artist_sublist,

  ...togetherModules,
  ...multiTogetherModules,
  ...followListenModules,
  ...privateMessageModules,
  ...playRecordModules,
  ...relayModules,
};
