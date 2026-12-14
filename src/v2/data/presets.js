// [fb·p2a] 现成盒（欢迎卡 / 换景）：每个是一条礼物编码，套用走打开链接的还原路径（applyBox）。
// 由 src/v2/shots/p9-phase2a/build-presets.mjs 生成，别手改编码；expect = 它该碰出的变化（tests/v2-presets.test.js 逐条核对）。
// 12-05 用户：不剧透顶级奇观（极光、平安夜）。缩略图在 public/ui/presets/<id>.webp。
export const PRESETS = Object.freeze([
  {
    "id": "hearth",
    "name": "炉边小夜",
    "line": "小木屋里生着炉火，还藏着两处「差一点」",
    "code": "BFDCAuCQVyMiRQjNFEFNyMVRSiaiFF64QIuZxnRBOsUQOLjD9FEH7m26EI6LaDAAPnYCZJd7B5aoWKiSbOqL6GxN2PBvtRVJpHFMb0ZToV3JR8Fr6WjUW3YmAMXg7rYeoe5O1ql_12KtJ92PGr4BX1-1AhElpy-J7WiwEW_gLUcjW9eYM4mjRpgkkAEEDAKtGPvu7A1n9W9fjZS7g1jBv2Pw5SYTe5OZd3wJuFQIosQJ8zX2HAkBv4N9Ka57jQ4pKRVb1hwnfh-nn1RWtIG6PfiNJ8HvLQ56AYpRJpSdNx5ByXxDC2l3n-Q",
    "expect": {
      "reactions": [
        "N17",
        "N10"
      ],
      "near": [
        "N1",
        "N2"
      ]
    }
  },
  {
    "id": "pine",
    "name": "节日大松",
    "line": "一棵大松挂满灯串，灯一照就成了节日树",
    "code": "BE7AK5mgrmCSuayGuCFNEMUXKwlFCHNEU6xQy85hF0UlDrg0GuFotoPlSuVKwUq5St1KvUrNStFKyUouUqlSkgYRAB6OdITRTyHCvaSaowFg5fKZpOniiHjx0MYQ-Q2StSUNGjRPP49GMuvjj0vBrtWUYmhDl51AnbkD4tZqGqQ4nAKeFo46U3-0YnzGs-tpknTAYv3kyCuLcy6JqaLx7vC3",
    "expect": {
      "reactions": [
        "N5",
        "N4",
        "N3"
      ],
      "wonders": [
        "festive"
      ]
    }
  },
  {
    "id": "snowmen",
    "name": "雪原",
    "line": "白茫茫一片，大雪人领着一家围着灯",
    "code": "BEzCqiCPCiM5KwziZjOrkN7FAwbcqD1yERURhTciHVyyi2g7lKuUqVSn1cqFKpUq9ShJCxA0f8jxWjaKFIrMp0lwEjj1fWmKUtKGz8AttJk-TDzemmTBjbjsNirAdFCu_kVnLg0eTgKRODZ0uAojzH7vP5EAhAMjmQ",
    "expect": {
      "reactions": [
        "N17",
        "N20",
        "N4"
      ]
    }
  },
  {
    "id": "garden",
    "name": "糖梅花园",
    "line": "糖梅树开了，树下的花都变成粉色",
    "code": "BE_MquFx1ExSOYGHFCYsUliUT185gbq4NvrixZckJMUEcxShlFGnTmWjWg_nNZKVypWalbqVepWqlZKVkpS9Sl6lJR5Cb9EQS-QjRNLwle_XU7ybPmZVKwO_VR7iXyEkEUfXwYhpvqz4pUL5-NZ_cxebbjwUE2iVlINMsBgA09506W6BBlLqZNi6ytYtfAA5dBIlTTMyGs7lgYObox8gjqz_6aQWmYafm3TxnfA8bYs486lDz0oR3EA2mkY",
    "expect": {
      "reactions": [
        "N5"
      ],
      "bridges": 1
    }
  },
  {
    "id": "lake",
    "name": "冰湖",
    "line": "一整片湖，雪人冻住了岸边一角，灯和星在水里拖着倒影",
    "code": "BErDY3DMMEMqtQl4agdr4MXuZR5FMHFEca3I6NaDzUp86mSlNFKvUrdSiQNUgJD_4uYJcE3f0adbldrkal11WB3HXUQn6PNwnG_GwgDWXkWoU9vQVljbsZgm7cY1pr80uFv8RGCmA_9IDU8HKbRZo-QSrKrrlGSO6tKTQ6OgnKt_U90",
    "expect": {
      "reactions": [
        "N2",
        "N12",
        "N21"
      ]
    }
  }
].map((p) => Object.freeze(p)));
export const presetById = (id) => PRESETS.find((p) => p.id === id) || null;
