import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import {
  COLOR_VALUES,
  type AudioClipTarget,
  type CatalogResponse,
  type DrawnCard,
  type GameSettings,
  type Joka,
  type PlaybackStage,
  type Poem,
  type SessionSnapshot,
  createDefaultGameSettings,
} from "../contracts/types";
import { type PlayableAudio } from "../utils/audioSequencer";
import { type GoshikiIpcClient } from "../utils/ipcClient";

const SAMPLE_JOKA: Joka = {
  title: "序歌（難波津の歌）",
  author: "王仁",
  authorKana: "わに",
  kami: {
    kanji: ["難波津に", "咲くやこの花", "冬ごもり"],
    fudaKana: ["なにはづに", "さくやこのはな", "ふゆごもり"],
    modernKana: ["なにわづに", "さくやこのはな", "ふゆごもり"],
    ttsReading: ["なにわずに", "さくやこのはな", "ふゆごもり"],
  },
  shimo: {
    kanji: ["今は春べと", "咲くやこの花"],
    fudaKana: ["いまははるべと", "さくやこのはな"],
    modernKana: ["いまははるべと", "さくやこのはな"],
    ttsReading: ["いまわはるべと", "さくやこのはな"],
  },
};

const POEM_TARGET: Poem = {
  id: 1,
  color: "pink",
  author: "天智天皇",
  authorKana: "てんじてんのう",
  kimarijiStandard: "あきの",
  kami: {
    kanji: ["秋の田の", "かりほの庵の", "苫をあらみ"],
    fudaKana: ["あきのたの", "かりほのいほの", "とまをあらみ"],
    modernKana: ["あきのたの", "かりおのいおの", "とまをあらみ"],
    ttsReading: ["あきのたの", "かりおのいおの", "とまをあらみ"],
  },
  shimo: {
    kanji: ["わが衣手は", "露にぬれつつ"],
    fudaKana: ["わがころもでは", "つゆにぬれつつ"],
    modernKana: ["わがころもでは", "つゆにぬれつつ"],
    ttsReading: ["わがころもでわ", "つゆにぬれつつ"],
  },
};

const POEM_KARAFUDA: Poem = {
  id: 17,
  color: "green",
  author: "在原業平朝臣",
  authorKana: "ありわらのなりひらあそん",
  kimarijiStandard: "ちは",
  kami: {
    kanji: ["ちはやぶる", "神代も聞かず", "龍田川"],
    fudaKana: ["ちはやぶる", "かみよもきかず", "たつたがは"],
    modernKana: ["ちはやぶる", "かみよもきかず", "たつたがわ"],
    ttsReading: ["ちはやぶる", "かみよもきかず", "たつたがわ"],
  },
  shimo: {
    kanji: ["からくれなゐに", "水くくるとは"],
    fudaKana: ["からくれなゐに", "みづくくるとは"],
    modernKana: ["からくれないに", "みずくくるとは"],
    ttsReading: ["からくれないに", "みずくくるとわ"],
  },
};

class StubAudio implements PlayableAudio {
  private _src = "";
  public defaultPlaybackRate = 1.0;
  public playbackRate = 1.0;
  public volume = 1.0;
  public preservesPitch = false;
  public playCalls = 0;
  public pauseCalls = 0;

  private readonly listeners: Record<"ended" | "error", Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
  };

  public get src(): string {
    return this._src;
  }

  public set src(value: string) {
    this._src = value;
    this.playbackRate = this.defaultPlaybackRate;
  }

  public play(): Promise<void> {
    this.playCalls += 1;
    return Promise.resolve();
  }

  public pause(): void {
    this.pauseCalls += 1;
  }

  public addEventListener(type: "ended" | "error", listener: () => void): void {
    this.listeners[type].add(listener);
  }

  public removeEventListener(
    type: "ended" | "error",
    listener: () => void,
  ): void {
    this.listeners[type].delete(listener);
  }
}

function makeSnapshot(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  const settings = overrides.settings ?? createDefaultGameSettings();
  return {
    phase: "idle",
    playbackStage: "idle",
    settings,
    joka: SAMPLE_JOKA,
    currentCard: null,
    history: [],
    progress: {
      drawnTotal: 0,
      totalCards: 20,
      totalTargetCards: 20,
      drawnTargetCards: 0,
      remainingTargetCards: 20,
      totalKarafudaCards: 0,
      drawnKarafudaCards: 0,
      remainingKarafudaCards: 0,
    },
    karafudaPoolEmpty: false,
    notice: null,
    ...overrides,
  };
}

function createMockIpc(
  initialSnapshot: SessionSnapshot = makeSnapshot(),
  firstCardOverride?: DrawnCard,
) {
  let sessionListener: ((snap: SessionSnapshot) => void) | null = null;
  let currentSnap = initialSnapshot;

  const catalog: CatalogResponse = {
    poems: [POEM_TARGET, POEM_KARAFUDA],
    joka: SAMPLE_JOKA,
    colorCounts: COLOR_VALUES.map((color) => ({ color, count: 20 })),
    audioMeta: {
      voices: [
        {
          id: "metan",
          speakerName: "四国めたん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:四国めたん",
          clipCount: 202,
        },
        {
          id: "zundamon",
          speakerName: "ずんだもん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:ずんだもん",
          clipCount: 202,
        },
      ],
      defaultVoice: "metan",
      mimeType: "audio/ogg",
      totalClipCount: 404,
      combinedCreditText: "VOICEVOX:四国めたん / VOICEVOX:ずんだもん",
    },
  };

  const getAudioClip = vi.fn((_target: AudioClipTarget) =>
    Promise.resolve(new ArrayBuffer(32)),
  );
  const startSession = vi.fn((settings: GameSettings) => {
    currentSnap = makeSnapshot({
      phase: settings.includeJoka ? "joka" : "playing",
      playbackStage: settings.includeJoka ? "idle" : "readingKami",
      settings,
      currentCard: settings.includeJoka
        ? null
        : (firstCardOverride ?? {
            sequenceNumber: 1,
            poem: POEM_TARGET,
            role: "target",
            dynamicKimariji: "あきの",
          }),
    });
    return Promise.resolve(currentSnap);
  });
  const nextCard = vi.fn(() => Promise.resolve(currentSnap));
  const pauseSession = vi.fn(() => {
    currentSnap = { ...currentSnap, phase: "paused", playbackStage: "idle" };
    return Promise.resolve(currentSnap);
  });
  const resumeSession = vi.fn(() => {
    currentSnap = { ...currentSnap, phase: "playing" };
    return Promise.resolve(currentSnap);
  });
  const setPlaybackStage = vi.fn((stage: PlaybackStage) => {
    currentSnap = { ...currentSnap, playbackStage: stage };
    return Promise.resolve(currentSnap);
  });
  const resetSession = vi.fn(() => {
    currentSnap = makeSnapshot({ phase: "idle", settings: currentSnap.settings });
    return Promise.resolve(currentSnap);
  });
  const updateSettings = vi.fn((settings: GameSettings) => {
    currentSnap = { ...currentSnap, settings };
    return Promise.resolve(currentSnap);
  });

  const getCatalog = vi.fn(() => Promise.resolve(catalog));
  const onSessionUpdated = vi.fn((handler: (snap: SessionSnapshot) => void) => {
    sessionListener = handler;
    return Promise.resolve(() => {
      sessionListener = null;
    });
  });

  const client: GoshikiIpcClient = {
    getCatalog,
    getAudioClip,
    getSessionSnapshot: () => Promise.resolve(currentSnap),
    updateSettings,
    startSession,
    nextCard,
    pauseSession,
    resumeSession,
    setPlaybackStage,
    resetSession,
    onSessionUpdated,
  };

  return {
    client,
    emitSession: (snap: SessionSnapshot) => {
      currentSnap = snap;
      sessionListener?.(snap);
    },
    spies: {
      getCatalog,
      onSessionUpdated,
      getAudioClip,
      startSession,
      nextCard,
      pauseSession,
      resumeSession,
      setPlaybackStage,
      resetSession,
      updateSettings,
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("五色百人一首 詠み人 UI 統合テスト", () => {
  it("新タイトル・序歌デフォルトOFF・フッタークレジット・0色ガード・全5色時の空札自動無効を表示する", async () => {
    const mock = createMockIpc();
    render(<App ipcClient={mock.client} />);

    expect(screen.getByRole("heading", { name: "五色百人一首 詠み人" })).toBeTruthy();

    // 序歌（難波津）から詠む はデフォルト OFF
    const jokaCheckbox = screen.getByLabelText(/序歌（難波津）から詠む/);
    expect(jokaCheckbox instanceof HTMLInputElement && !jokaCheckbox.checked).toBe(true);

    // フッターに2話者クレジットが表示される
    const footerCredit = await screen.findByTestId("voicevox-credit-footer");
    expect(footerCredit.textContent).toContain("VOICEVOX:四国めたん");
    expect(footerCredit.textContent).toContain("VOICEVOX:ずんだもん");

    // 履歴ドロワーは初期状態では閉じている
    expect(screen.queryByRole("dialog", { name: "読み上げ履歴" })).toBeNull();

    // 全解除 → 0色警告＆開始ボタン無効
    fireEvent.click(screen.getByRole("button", { name: "全解除" }));
    expect(screen.getByText("1色以上を選択してください。")).toBeTruthy();
    const startBtns = screen.getAllByRole("button", { name: /詠み上げを始める/ });
    for (const btn of startBtns) {
      expect(btn.hasAttribute("disabled")).toBe(true);
    }

    // 全選択 → 全5色選択中は空札無効の案内を表示
    fireEvent.click(screen.getByRole("button", { name: "全選択" }));
    expect(
      screen.getByText(/全5色選択中は未選択色がないため無効です/),
    ).toBeTruthy();
    const karafudaCheckbox = screen.getByLabelText(/空札を混ぜる/);
    expect(karafudaCheckbox.hasAttribute("disabled")).toBe(true);
  });

  it("読み上げ中の札で現代表記・札表記並列表示・縦書き切替・差分ハイライト・決まり字2種・空札警告・履歴ドロワー・画面保護が動作する", async () => {
    const targetCard: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      dynamicKimariji: "あき",
    };
    const karafudaCard: DrawnCard = {
      sequenceNumber: 2,
      poem: POEM_KARAFUDA,
      role: "karafuda",
      dynamicKimariji: "ち",
    };

    const settings: GameSettings = {
      ...createDefaultGameSettings(),
      selectedColors: ["pink"],
      karafuda: {
        enabled: true,
        preset: "standard",
        ratioPercent: 25,
        maxCount: null,
        fixedCount: null,
        revealRoleImmediately: true,
        activateBelowRemaining: null,
        allowedColors: null,
      },
    };

    const playingSnap = makeSnapshot({
      phase: "playing",
      playbackStage: "readingKami",
      settings,
      currentCard: karafudaCard,
      history: [targetCard],
      progress: {
        drawnTotal: 2,
        totalCards: 25,
        totalTargetCards: 20,
        drawnTargetCards: 1,
        remainingTargetCards: 19,
        totalKarafudaCards: 5,
        drawnKarafudaCards: 1,
        remainingKarafudaCards: 4,
      },
    });

    const mock = createMockIpc(playingSnap);
    render(<App ipcClient={mock.client} />);

    // 空札の朱色警告リボンが表示される
    const karafudaAlert = await screen.findByTestId("karafuda-alert");
    expect(karafudaAlert.textContent).toContain("空札・お手つき注意");

    // 現代表記・札表記の並列カラムに差分ハイライトがある
    const modernCol = screen.getByTestId("modern-kana-column");
    const fudaCol = screen.getByTestId("fuda-kana-column");
    expect(modernCol.textContent).toContain("たつたがわ");
    expect(fudaCol.textContent).toContain("たつたがは");
    expect(modernCol.querySelectorAll('mark[data-diff="true"]').length).toBeGreaterThan(
      0,
    );
    expect(fudaCol.querySelectorAll('mark[data-diff="true"]').length).toBeGreaterThan(
      0,
    );

    // 横書き → 縦書き切替が動作する
    const grid = screen.getByTestId("parallel-reading-grid");
    expect(grid.getAttribute("data-writing-mode")).toBe("horizontal");
    fireEvent.click(screen.getByRole("button", { name: "縦書き" }));
    expect(grid.getAttribute("data-writing-mode")).toBe("vertical");

    // 漢字原典・作者・動的決まり字・標準決まり字が表示される
    expect(screen.getByText(/龍田川/)).toBeTruthy();
    expect(screen.getByText("在原業平朝臣")).toBeTruthy();
    expect(screen.getByTestId("dynamic-kimariji").textContent).toContain("ち");
    expect(screen.getByTestId("standard-kimariji").textContent).toContain("ちは");

    // ヘッダーの「履歴」クリックで履歴ドロワーが開き1枚目が表示される
    fireEvent.click(screen.getByRole("button", { name: /履歴/ }));
    expect(screen.getByRole("dialog", { name: "読み上げ履歴" })).toBeTruthy();
    expect(screen.getByText("#1")).toBeTruthy();
    expect(screen.getByText("1番")).toBeTruthy();
    expect(screen.getByText("あきのたの")).toBeTruthy();
    expect(screen.getByText("天智天皇")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "履歴を閉じる" }));
    expect(screen.queryByRole("dialog", { name: "読み上げ履歴" })).toBeNull();

    // 画面保護ボタンでプライバシー保護カーテンに切り替わる
    fireEvent.click(screen.getByRole("button", { name: "画面保護" }));
    expect(screen.getByTestId("privacy-curtain")).toBeTruthy();
    expect(screen.queryByTestId("modern-kana-column")).toBeNull();
  });

  it("四国めたん／ずんだもん切替と再生速度バー（0.60x〜1.80x＋0.80xプリセット）が動作する", async () => {
    const audios: StubAudio[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    const mock = createMockIpc(
      makeSnapshot({
        settings: {
          ...createDefaultGameSettings(),
          includeJoka: false,
        },
      }),
    );

    render(
      <App
        ipcClient={mock.client}
        audioOptions={{
          createAudio: () => {
            const audio = new StubAudio();
            audios.push(audio);
            return audio;
          },
          createObjectUrl: () => {
            const url = `blob:test-${String(createdUrls.length + 1)}`;
            createdUrls.push(url);
            return url;
          },
          revokeObjectUrl: (url) => {
            revokedUrls.push(url);
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(mock.spies.onSessionUpdated).toHaveBeenCalled();
    });

    // 操作バーのクイック切替で「ずんだもん」を選択して開始
    fireEvent.click(screen.getByRole("button", { name: "ずんだもん" }));
    const startBtns = screen.getAllByRole("button", { name: /詠み上げを始める/ });
    const heroStart = startBtns[0];
    expect(heroStart).toBeDefined();
    if (heroStart !== undefined) {
      fireEvent.click(heroStart);
    }

    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "zundamon",
        poemId: 1,
        part: "kami",
      });
    });

    await waitFor(() => {
      expect(audios.length).toBeGreaterThan(0);
    });
    const activeAudio = audios[0];
    expect(activeAudio?.preservesPitch).toBe(true);
    expect(activeAudio?.playbackRate).toBe(1.0);

    // ライブ再生速度バーの 0.80x プリセットをクリック → 再生中 audio に即時反映！
    fireEvent.click(screen.getByRole("button", { name: "0.80x" }));
    expect(screen.getByTestId("live-speed-value").textContent).toBe("0.80x");
    expect(activeAudio?.playbackRate).toBe(0.8);
    expect(activeAudio?.defaultPlaybackRate).toBe(0.8);
    expect(activeAudio?.preservesPitch).toBe(true);

    // 詠み手・速度タブで両話者ラジオ・全404音声クレジットを確認
    fireEvent.click(screen.getByRole("tab", { name: "詠み手・速度" }));
    expect(screen.getByTestId("audio-meta-box").textContent).toContain("全404音声");
    expect(screen.getByRole("radio", { name: /四国めたん/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /ずんだもん/ })).toBeTruthy();

    // リセットで blob URL が確実に解放される
    fireEvent.click(screen.getByRole("button", { name: "リセット" }));
    await waitFor(() => {
      expect(revokedUrls).toEqual(createdUrls);
    });
  });

  it("操作バー（全体/上の句/下の句再読）とキーボードショートカット（Space/P/S/H）が正しく動作する", async () => {
    const card: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      dynamicKimariji: "あきの",
    };
    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingShimoFirst",
        currentCard: card,
      }),
    );

    render(
      <App
        ipcClient={mock.client}
        audioOptions={{
          createAudio: () => new StubAudio(),
          createObjectUrl: () => "blob:shortcut-test",
          revokeObjectUrl: vi.fn(),
        }}
      />,
    );
    await screen.findByTestId("reading-card");

    // 上の句のみ再読 → getAudioClip(metan, poem 1, kami)
    fireEvent.click(screen.getByRole("button", { name: "上の句" }));
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "metan",
        poemId: 1,
        part: "kami",
      });
    });

    // 下の句のみ再読 → getAudioClip(metan, poem 1, shimo)
    fireEvent.click(screen.getByRole("button", { name: "下の句" }));
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "metan",
        poemId: 1,
        part: "shimo",
      });
    });

    // キーボードショートカット: Space (次の札), P (一時停止), S (停止), H (画面保護)
    fireEvent.keyDown(window, { code: "Space", key: " " });
    await waitFor(() => {
      expect(mock.spies.nextCard).toHaveBeenCalled();
      expect(
        screen.getByRole("button", { name: /一時停止/ }).hasAttribute("disabled"),
      ).toBe(false);
    });
    // nextCard 完了後に P (一時停止) が効く
    fireEvent.keyDown(window, { key: "p" });
    await waitFor(() => {
      expect(mock.spies.pauseSession).toHaveBeenCalled();
    });
    fireEvent.keyDown(window, { key: "s" });
    fireEvent.keyDown(window, { key: "h" });

    await waitFor(() => {
      expect(mock.spies.setPlaybackStage).toHaveBeenCalledWith("idle");
    });
    expect(screen.getByTestId("privacy-curtain")).toBeTruthy();
  });

  it("revealRoleImmediately=false での手動役割開示がリセット後の別試合へ漏洩しない", async () => {
    const concealedSettings: GameSettings = {
      ...createDefaultGameSettings(),
      selectedColors: ["pink"],
      includeJoka: false,
      karafuda: {
        enabled: true,
        preset: "standard",
        ratioPercent: 25,
        maxCount: null,
        fixedCount: null,
        revealRoleImmediately: false,
        activateBelowRemaining: null,
        allowedColors: null,
      },
      speech: {
        ...createDefaultGameSettings().speech,
        backend: "off",
      },
    };

    const match1Card: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_KARAFUDA,
      role: "karafuda",
      dynamicKimariji: "ち",
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingKami",
        settings: concealedSettings,
        currentCard: match1Card,
      }),
      match1Card,
    );

    render(<App ipcClient={mock.client} />);

    // 第1試合1枚目: 初期は伏せ中
    const cardMatch1 = await screen.findByTestId("reading-card");
    expect(cardMatch1.getAttribute("data-role")).toBe("concealed");

    // 手動で「役割を確認」→ 空札が開示される
    fireEvent.click(screen.getByRole("button", { name: "役割を確認" }));
    expect(screen.getByTestId("karafuda-alert")).toBeTruthy();

    // リセット → 第2試合を開始（同じ sequenceNumber: 1 でも漏洩せず伏せ中）
    fireEvent.click(screen.getByRole("button", { name: "リセット" }));
    const startBtns = await screen.findAllByRole("button", {
      name: /詠み上げを始める/,
    });
    const firstStart = startBtns[0];
    expect(firstStart).toBeDefined();
    if (firstStart !== undefined) {
      fireEvent.click(firstStart);
    }

    const cardMatch2 = await screen.findByTestId("reading-card");
    expect(cardMatch2.getAttribute("data-role")).toBe("concealed");
    expect(screen.queryByTestId("karafuda-alert")).toBeNull();
  });

  it("StrictMode 下でも updateDraftSettings の IPC 同期が1操作につき1回のみ呼ばれる", async () => {
    const mock = createMockIpc();
    render(
      <StrictMode>
        <App ipcClient={mock.client} />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(mock.spies.onSessionUpdated).toHaveBeenCalled();
    });
    mock.spies.updateSettings.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "1.25x" }));
    await waitFor(() => {
      expect(mock.spies.updateSettings).toHaveBeenCalledTimes(1);
    });
  });

  it("空札の「指定枚数を切ってから」設定と動的プレビュー・試合中ゲート表示が動作する", async () => {
    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingKami",
        settings: {
          ...createDefaultGameSettings(),
          selectedColors: ["blue"],
          karafuda: {
            enabled: true,
            preset: "standard",
            ratioPercent: 25,
            maxCount: null,
            fixedCount: null,
            revealRoleImmediately: true,
            activateBelowRemaining: 8,
            allowedColors: null,
          },
        },
        currentCard: {
          sequenceNumber: 5,
          poem: POEM_TARGET,
          role: "target",
          dynamicKimariji: "あきの",
        },
        progress: {
          drawnTotal: 5,
          totalCards: 25,
          totalTargetCards: 20,
          drawnTargetCards: 5,
          remainingTargetCards: 15,
          totalKarafudaCards: 5,
          drawnKarafudaCards: 0,
          remainingKarafudaCards: 5,
        },
      }),
    );

    render(<App ipcClient={mock.client} />);

    // 残り15枚 >= 8 → 空札待機中バッジが表示される
    const gate = await screen.findByTestId("karafuda-gate-status");
    expect(gate.textContent).toContain("空札待機中（残り8枚未満で解禁）");

    // プリセット「5枚」を押すとプレビューが「序盤 16枚は本札のみ」「残り 5枚を切った」へ即時更新される
    fireEvent.click(screen.getByRole("button", { name: "5枚" }));
    const preview = screen.getByTestId("karafuda-threshold-preview");
    expect(preview.textContent).toContain("序盤 16枚は本札のみ");
    expect(preview.textContent).toContain("残り 5枚を切った");
  });

  it("空札の色指定（重複自動除外）と枚数直接指定（fixedCount）をUIから操作できる", async () => {
    const mock = createMockIpc(
      makeSnapshot({
        phase: "idle",
        settings: {
          ...createDefaultGameSettings(),
          selectedColors: ["blue"],
          karafuda: {
            enabled: true,
            preset: "standard",
            ratioPercent: 25,
            maxCount: null,
            fixedCount: null,
            revealRoleImmediately: true,
            activateBelowRemaining: null,
            allowedColors: null,
          },
        },
      }),
    );

    render(<App ipcClient={mock.client} />);
    await waitFor(() => {
      expect(mock.spies.onSessionUpdated).toHaveBeenCalled();
    });

    // 色を指定モードへ切替 → 初期状態で未選択4色（ピンク・黄・緑・オレンジ）
    fireEvent.click(screen.getByRole("radio", { name: "色を指定" }));
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe(
      "ピンク・黄・緑・オレンジ",
    );

    // 解除 → 緑のみ選択
    fireEvent.click(screen.getByRole("button", { name: "解除" }));
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe("未選択");
    const colorPicker = screen.getByTestId("karafuda-color-picker");
    const greenLabel = Array.from(colorPicker.querySelectorAll("label")).find((el) =>
      el.textContent.includes("緑"),
    );
    expect(greenLabel).toBeDefined();
    if (greenLabel !== undefined) {
      fireEvent.click(greenLabel);
    }
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe("緑");

    // 枚数指定モードへ切替 → プリセット「3枚」＋数値入力「14」
    fireEvent.click(screen.getByRole("radio", { name: "枚数指定" }));
    fireEvent.click(screen.getByRole("button", { name: "3枚" }));
    expect(screen.getByTestId("karafuda-fixed-count-value").textContent).toBe("3枚");
    fireEvent.change(screen.getByLabelText("空札の枚数（数値入力）"), {
      target: { value: "14" },
    });
    expect(screen.getByTestId("karafuda-fixed-count-value").textContent).toBe("14枚");

    // 本札側に「緑」を追加すると、空札の色指定から「緑」が自動で外れる
    const colorGroup = screen.getByRole("group", { name: "五色選択" });
    const mainGreenLabel = Array.from(colorGroup.querySelectorAll("label")).find((el) =>
      el.textContent.includes("緑"),
    );
    expect(mainGreenLabel).toBeDefined();
    if (mainGreenLabel !== undefined) {
      fireEvent.click(mainGreenLabel);
    }
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe("未選択");
    await waitFor(() => {
      const lastCall =
        mock.spies.updateSettings.mock.calls[
          mock.spies.updateSettings.mock.calls.length - 1
        ];
      expect(lastCall?.[0].karafuda.allowedColors).toEqual([]);
      expect(lastCall?.[0].karafuda.fixedCount).toBe(14);
    });
  });

  it("nextCard の非同期応答が後から戻っても停止（stopSpeech）後に多重・誤再生しない", async () => {
    const deferred: { resolve: ((snap: SessionSnapshot) => void) | null } = {
      resolve: null,
    };
    const audios: StubAudio[] = [];

    const firstCard: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      dynamicKimariji: "あきの",
    };
    const secondCard: DrawnCard = {
      sequenceNumber: 2,
      poem: POEM_KARAFUDA,
      role: "karafuda",
      dynamicKimariji: "ち",
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingKami",
        currentCard: firstCard,
      }),
    );
    mock.spies.nextCard.mockImplementation(
      () =>
        new Promise<SessionSnapshot>((resolve) => {
          deferred.resolve = resolve;
        }),
    );

    render(
      <App
        ipcClient={mock.client}
        audioOptions={{
          createAudio: () => {
            const a = new StubAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => `blob:race-${String(audios.length)}`,
          revokeObjectUrl: vi.fn(),
        }}
      />,
    );
    await screen.findByTestId("reading-card");

    // 次の札を押して応答待ちの間にキーボード S で停止する
    fireEvent.click(screen.getByRole("button", { name: /次の札へ/ }));
    fireEvent.keyDown(window, { key: "s" });

    // 古い nextCard 応答が遅れて解決しても、音声再生は開始されず表示札も1枚目のまま
    await act(async () => {
      deferred.resolve?.(
        makeSnapshot({
          phase: "playing",
          playbackStage: "idle",
          currentCard: secondCard,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mock.spies.setPlaybackStage).toHaveBeenCalledWith("idle");
    expect(mock.spies.getAudioClip).not.toHaveBeenCalled();
    expect(audios.length).toBe(0);
    expect(screen.getByText(/第 1 番/)).toBeTruthy();
  });
});
