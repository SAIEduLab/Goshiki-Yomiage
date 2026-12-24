import { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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
  modernTranslation:
    "難波津に咲くこの梅の花よ、長い冬ごもりの時を終えて、今こそ春だと美しく咲き誇っている。",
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
  modernTranslation:
    "秋の田の仮小屋の屋根を葺く苫の目が粗いので、私の着物の袖は夜露に濡れ続けていることよ。",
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
  modernTranslation:
    "不思議なことが多かった神代にも聞いたことがない、龍田川が一面の紅葉で真っ赤に水を絞り染めにするとは。",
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

  public emitEnded(): void {
    for (const listener of [...this.listeners.ended]) {
      listener();
    }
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
      totalTargetCards: 20,
      drawnTargetCards: 0,
      remainingTargetCards: 20,
      drawnKarafudaCards: 0,
      karafudaPoolSize: 80,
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
          clipCount: 404,
        },
        {
          id: "zundamon",
          speakerName: "ずんだもん",
          styleName: "ノーマル",
          creditText: "VOICEVOX:ずんだもん",
          clipCount: 404,
        },
        {
          id: "ritsu",
          speakerName: "波音リツ",
          styleName: "ノーマル",
          creditText: "VOICEVOX:波音リツ",
          clipCount: 404,
        },
      ],
      defaultVoice: "metan",
      mimeType: "audio/ogg",
      totalClipCount: 1212,
      combinedCreditText:
        "VOICEVOX:四国めたん / VOICEVOX:ずんだもん / VOICEVOX:波音リツ",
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
            karafudaSource: null,
            dynamicKimariji: "あきの",
          }),
      progress: {
        drawnTotal: settings.includeJoka ? 0 : 1,
        totalTargetCards: 20,
        drawnTargetCards: settings.includeJoka ? 0 : 1,
        remainingTargetCards: settings.includeJoka ? 20 : 19,
        drawnKarafudaCards: 0,
        karafudaPoolSize: 80,
      },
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
    setCurrentSnapshot: (snap: SessionSnapshot) => {
      currentSnap = snap;
    },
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
  it("新タイトル・序歌デフォルトOFF・3話者クレジット・0色ガード・全5色＋既読本札ONによるお手つき有効化を表示する", async () => {
    const mock = createMockIpc();
    render(<App ipcClient={mock.client} />);

    expect(screen.getByRole("heading", { name: "五色百人一首 詠み人" })).toBeTruthy();

    // 序歌（難波津）から詠む はデフォルト OFF
    const jokaCheckbox = screen.getByLabelText(/序歌（難波津）から詠む/);
    expect(jokaCheckbox instanceof HTMLInputElement && !jokaCheckbox.checked).toBe(true);

    // フッターに3話者クレジット（四国めたん / ずんだもん / 波音リツ）が表示される
    const footerCredit = await screen.findByTestId("voicevox-credit-footer");
    expect(footerCredit.textContent).toContain("VOICEVOX:四国めたん");
    expect(footerCredit.textContent).toContain("VOICEVOX:ずんだもん");
    expect(footerCredit.textContent).toContain("VOICEVOX:波音リツ");

    // 履歴ドロワーは初期状態では閉じている
    expect(screen.queryByRole("dialog", { name: "読み上げ履歴" })).toBeNull();

    // 全解除 → 0色警告＆開始ボタン無効
    fireEvent.click(screen.getByRole("button", { name: "全解除" }));
    expect(screen.getByText("1色以上を選択してください。")).toBeTruthy();
    const startBtns = screen.getAllByRole("button", { name: /詠み上げを始める/ });
    for (const btn of startBtns) {
      expect(btn.hasAttribute("disabled")).toBe(true);
    }

    // 全選択 → 全5色選択中かつ既読本札OFFなら案内を表示（ただしトグル自体は操作可能！）
    fireEvent.click(screen.getByRole("button", { name: "全選択" }));
    expect(
      screen.getByText(
        /未選択色がないため、「既に詠んだ本札も混ぜる」をONにするか1〜4色を選択してください/,
      ),
    ).toBeTruthy();
    const karafudaCheckbox = screen.getByLabelText(/お手つき札を混ぜる/);
    expect(karafudaCheckbox.hasAttribute("disabled")).toBe(false);

    // お手つき札をON → 「既に詠んだ本札も混ぜる」をONにすると警告が消えて全5色でも有効化！
    fireEvent.click(karafudaCheckbox);
    const alreadyReadCheckbox = screen.getByLabelText(/既に詠んだ本札も混ぜる/);
    fireEvent.click(alreadyReadCheckbox);
    expect(
      screen.queryByText(/未選択色がないため、「既に詠んだ本札も混ぜる」をONにするか/),
    ).toBeNull();
    const summary = screen.getByTestId("deck-summary-note");
    expect(summary.textContent).toContain("本札 100枚");
    expect(summary.textContent).toContain("確率25%");
    expect(summary.textContent).toContain("既読本札");
    expect(summary.textContent).toContain("本札完読で終了");
  });

  it("読み上げ中の札でネタバレ残数なし進捗・alreadyReadアラート・現代表記/札表記並列・縦書き・決まり字2種・履歴・画面保護が動作する", async () => {
    const targetCard: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "あき",
    };
    const alreadyReadKarafuda: DrawnCard = {
      sequenceNumber: 2,
      poem: POEM_KARAFUDA,
      role: "karafuda",
      karafudaSource: "alreadyRead",
      dynamicKimariji: "ち",
    };

    const settings: GameSettings = {
      ...createDefaultGameSettings(),
      selectedColors: ["pink", "green"],
      karafuda: {
        enabled: true,
        preset: "standard",
        probabilityPercent: 25,
        maxCount: null,
        includeAlreadyRead: true,
        revealRoleImmediately: true,
        activateBelowRemaining: null,
        allowedColors: null,
      },
    };

    const playingSnap = makeSnapshot({
      phase: "playing",
      playbackStage: "readingKami",
      settings,
      currentCard: alreadyReadKarafuda,
      history: [targetCard],
      progress: {
        drawnTotal: 2,
        totalTargetCards: 40,
        drawnTargetCards: 1,
        remainingTargetCards: 39,
        drawnKarafudaCards: 1,
        karafudaPoolSize: 60,
      },
    });

    const mock = createMockIpc(playingSnap);
    render(<App ipcClient={mock.client} />);

    // 進捗表示はネタバレ残数（/ 40 や 空札 残）を一切出さず、第 X 札 ・ 残り本札 Y ・ お手つき Z を表示
    const progressEl = await screen.findByTestId("stage-progress");
    expect(progressEl.textContent).toContain("第 2 札");
    expect(progressEl.textContent).toContain("残り本札 39");
    expect(progressEl.textContent).toContain("お手つき 1");
    expect(progressEl.textContent).not.toContain("空札 残");
    expect(progressEl.textContent).not.toContain("/ 40");

    // alreadyRead 由来のお手つきアラートリボンが表示される
    const karafudaAlert = screen.getByTestId("karafuda-alert");
    expect(karafudaAlert.textContent).toContain("空札・お手つき注意");
    expect(karafudaAlert.textContent).toContain(
      "既に詠んだ「緑」の本札です（お手つき注意）",
    );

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

  it("現代語訳モード: 初期OFF・上部バー/サイドバー/Tキー連動・本試合/序歌/完読/履歴表示・画面保護(H)での遮蔽", async () => {
    const targetCard: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "あきの",
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingKami",
        currentCard: targetCard,
        history: [targetCard],
        progress: {
          drawnTotal: 1,
          totalTargetCards: 20,
          drawnTargetCards: 1,
          remainingTargetCards: 19,
          drawnKarafudaCards: 0,
          karafudaPoolSize: 80,
        },
      }),
    );

    render(<App ipcClient={mock.client} />);
    await screen.findByTestId("reading-card");

    // 初期状態は現代語訳 OFF（本試合・履歴詳細ともに非表示）
    expect(screen.queryByTestId("poem-modern-translation")).toBeNull();
    const topToggle = screen.getByRole("button", { name: "現代語訳 OFF" });
    expect(topToggle.getAttribute("aria-pressed")).toBe("false");
    const sidebarToggle = screen.getByLabelText(/現代語訳を表示（T）/);
    expect(sidebarToggle instanceof HTMLInputElement && !sidebarToggle.checked).toBe(
      true,
    );

    // 上部バーから ON → 本試合に現代語訳が表示され、サイドバーとも同期
    fireEvent.click(topToggle);
    expect(screen.getByTestId("poem-modern-translation").textContent).toContain(
      POEM_TARGET.modernTranslation,
    );
    expect(sidebarToggle instanceof HTMLInputElement && sidebarToggle.checked).toBe(
      true,
    );

    // 履歴ドロワー詳細にも現代語訳が表示される
    fireEvent.click(screen.getByRole("button", { name: /履歴/ }));
    fireEvent.click(screen.getByRole("button", { name: /あきのたの/ }));
    expect(screen.getByTestId("history-translation-1").textContent).toContain(
      POEM_TARGET.modernTranslation,
    );
    fireEvent.click(screen.getByRole("button", { name: "履歴を閉じる" }));

    // 画面保護（H）を有効にすると現代語訳も完全に隠れる
    fireEvent.keyDown(window, { key: "h" });
    expect(screen.getByTestId("privacy-curtain")).toBeTruthy();
    expect(screen.queryByTestId("poem-modern-translation")).toBeNull();
    fireEvent.keyDown(window, { key: "h" });
    expect(screen.getByTestId("poem-modern-translation")).toBeTruthy();

    // 序歌フェーズでも現代語訳が表示され、画面保護（H）で確実に遮蔽される
    act(() => {
      mock.emitSession(
        makeSnapshot({
          phase: "joka",
          playbackStage: "readingKami",
          currentCard: null,
        }),
      );
    });
    expect(screen.getByTestId("joka-modern-translation").textContent).toContain(
      SAMPLE_JOKA.modernTranslation,
    );
    fireEvent.keyDown(window, { key: "h" });
    expect(screen.getByTestId("privacy-curtain")).toBeTruthy();
    expect(screen.queryByTestId("joka-modern-translation")).toBeNull();
    fireEvent.keyDown(window, { key: "h" });
    expect(screen.getByTestId("joka-modern-translation")).toBeTruthy();

    // 完読画面の最後の一首にも現代語訳が表示される
    act(() => {
      mock.emitSession(
        makeSnapshot({
          phase: "finished",
          playbackStage: "idle",
          currentCard: null,
          history: [targetCard],
        }),
      );
    });
    expect(screen.getByTestId("finished-modern-translation").textContent).toContain(
      POEM_TARGET.modernTranslation,
    );

    // キーボード T で OFF へ切替、もう一度 T で ON へ切替
    fireEvent.keyDown(window, { key: "t" });
    expect(screen.queryByTestId("finished-modern-translation")).toBeNull();
    fireEvent.keyDown(window, { key: "T" });
    expect(screen.getByTestId("finished-modern-translation")).toBeTruthy();

    // テキスト入力フォーカス中の T キーは isEditableTarget ガードで無視される
    const karafudaSwitch = screen.getByLabelText(/お手つき札を混ぜる/);
    fireEvent.click(karafudaSwitch);
    const capInput = screen.getByLabelText(/上限枚数/);
    fireEvent.keyDown(capInput, { key: "t" });
    expect(screen.getByTestId("finished-modern-translation")).toBeTruthy();
  });

  it("四国めたん／ずんだもん切替・丁寧／競技クイック切替・試し聞き連動・再生速度バー（preservesPitch=true）が動作する（波音リツは専用テストで検証）", async () => {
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

    // 下部ライブバーのクイック切替で「ずんだもん」＋「競技」を選択
    fireEvent.click(screen.getByRole("button", { name: "ずんだもん" }));
    fireEvent.click(screen.getByRole("button", { name: "競技" }));
    expect(screen.getByTestId("idle-reading-mode").textContent).toContain(
      "ずんだもん・競技（1首）",
    );

    // 詠み手・速度タブで1212音声3話者クレジット・競技進行UI・試し聞き(competitive連動)を確認
    fireEvent.click(screen.getByRole("tab", { name: "詠み手・速度" }));
    const metaBox = screen.getByTestId("audio-meta-box");
    expect(metaBox.textContent).toContain("全1212音声");
    expect(metaBox.textContent).toContain("VOICEVOX:波音リツ");
    expect(screen.getByTestId("competitive-mode-box")).toBeTruthy();

    // 返し連読へ切替 → 返し間合いスライダー(0〜5000ms)＆推奨間合い適用ボタンが動作する
    fireEvent.click(screen.getByRole("radio", { name: /返し連読/ }));
    const kaeshiSlider = screen.getByLabelText(/返し → 次首上の句の間合い/);
    expect(kaeshiSlider.getAttribute("max")).toBe("5000");
    fireEvent.change(kaeshiSlider, { target: { value: "1500" } });
    expect(screen.getByTestId("kaeshi-pause-value").textContent).toBe("1.5秒");
    fireEvent.click(
      screen.getByRole("button", { name: "競技推奨の間合いを適用" }),
    );
    expect(screen.getByTestId("kaeshi-pause-value").textContent).toBe("1.0秒");
    fireEvent.click(screen.getByRole("radio", { name: "1首完結" }));

    fireEvent.click(screen.getByRole("button", { name: "試し聞き" }));
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "joka",
        voice: "zundamon",
        style: "competitive",
        part: "kami",
      });
    });
    audios[0]?.emitEnded();

    // 開始 → competitive スタイルで1首目上の句が取得される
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
        style: "competitive",
        poemId: 1,
        part: "kami",
      });
    });

    const activeAudio = audios[1];
    expect(activeAudio?.preservesPitch).toBe(true);
    expect(activeAudio?.playbackRate).toBe(1.0);

    // ライブ再生速度バーの 0.80x プリセットをクリック → 再生中 audio に即時反映！
    fireEvent.click(screen.getByRole("button", { name: "0.80x" }));
    expect(screen.getByTestId("live-speed-value").textContent).toBe("0.80x");
    expect(activeAudio?.playbackRate).toBe(0.8);
    expect(activeAudio?.defaultPlaybackRate).toBe(0.8);
    expect(activeAudio?.preservesPitch).toBe(true);

    // リセットで blob URL が確実に解放される
    fireEvent.click(screen.getByRole("button", { name: "リセット" }));
    await waitFor(() => {
      expect(revokedUrls).toEqual(createdUrls);
    });
  });

  it("競技「返し連読」UIフロー: 上の句待機→返し→スキップ連打→最終本札で「返し詠み→完読」・通常モードで「完読する」・音声オフ即進行", async () => {
    const audios: StubAudio[] = [];
    const card1: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "あきの",
    };
    const card2Last: DrawnCard = {
      sequenceNumber: 2,
      poem: POEM_KARAFUDA,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "ちは",
    };

    const kaeshiSettings: GameSettings = {
      ...createDefaultGameSettings(),
      includeJoka: false,
      speech: {
        ...createDefaultGameSettings().speech,
        backend: "embedded",
        voice: "metan",
        readingStyle: "competitive",
        competitiveFlow: "kaeshi",
        kaeshiPauseMs: 500,
      },
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "completed",
        settings: kaeshiSettings,
        currentCard: card1,
        progress: {
          drawnTotal: 1,
          totalTargetCards: 2,
          drawnTargetCards: 1,
          remainingTargetCards: 1,
          drawnKarafudaCards: 0,
          karafudaPoolSize: 80,
        },
      }),
    );

    const secondSnap = makeSnapshot({
      phase: "playing",
      playbackStage: "idle",
      settings: kaeshiSettings,
      currentCard: card2Last,
      history: [card1],
      progress: {
        drawnTotal: 2,
        totalTargetCards: 2,
        drawnTargetCards: 2,
        remainingTargetCards: 0,
        drawnKarafudaCards: 0,
        karafudaPoolSize: 80,
      },
    });
    mock.spies.nextCard.mockImplementationOnce(() => {
      mock.setCurrentSnapshot(secondSnap);
      return Promise.resolve(secondSnap);
    });

    render(
      <App
        ipcClient={mock.client}
        audioOptions={{
          createAudio: () => {
            const a = new StubAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => `blob:kaeshi-ui-${String(audios.length)}`,
          revokeObjectUrl: vi.fn(),
        }}
      />,
    );

    await screen.findByTestId("reading-card");

    // 返し連読モードの本試合待機中: プライマリボタンは「返し→次の札へ」
    const kaeshiBtn = screen.getByRole("button", { name: /返し→次の札へ/ });
    fireEvent.click(kaeshiBtn);

    // 即座には client.nextCard() を呼ばず、現在札(1番)の下の句(返し)を再生開始！
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "metan",
        style: "competitive",
        poemId: 1,
        part: "shimo",
      });
    });
    expect(mock.spies.nextCard).not.toHaveBeenCalled();

    // 返し再生中のボタンラベルが「スキップして次へ」へ変化し、再クリックで即 client.nextCard() へスキップ！
    const skipBtn = await screen.findByRole("button", {
      name: /スキップして次へ/,
    });
    fireEvent.click(skipBtn);

    await waitFor(() => {
      expect(mock.spies.nextCard).toHaveBeenCalledTimes(1);
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "metan",
        style: "competitive",
        poemId: 17,
        part: "kami",
      });
    });

    // 残り本札 0（最終本札）のとき、返し連読なら「返し詠み→完読」、丁寧モードへ切替えると「完読する」表示！
    expect(screen.getByRole("button", { name: /返し詠み→完読/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "丁寧" }));
    expect(screen.getByRole("button", { name: /完読する/ })).toBeTruthy();

    // 音声オフ時は返し連読設定でも即 client.nextCard() が呼ばれる
    fireEvent.click(screen.getByRole("button", { name: "競技" }));
    fireEvent.click(screen.getByRole("tab", { name: "詠み手・速度" }));
    fireEvent.click(screen.getByRole("radio", { name: "音声オフ" }));
    mock.spies.nextCard.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /完読する/ }));
    await waitFor(() => {
      expect(mock.spies.nextCard).toHaveBeenCalledTimes(1);
    });
  });

  it("操作バー（全体/上の句/下の句再読）とキーボードショートカット（Space/P/S/H）が正しく動作する", async () => {
    const card: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_TARGET,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "あきの",
    };
    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingShimoFirst",
        currentCard: card,
        progress: {
          drawnTotal: 1,
          totalTargetCards: 20,
          drawnTargetCards: 1,
          remainingTargetCards: 19,
          drawnKarafudaCards: 0,
          karafudaPoolSize: 80,
        },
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

    // 上の句のみ再読 → getAudioClip(metan, polite, poem 1, kami)
    fireEvent.click(screen.getByRole("button", { name: "上の句" }));
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "metan",
        style: "polite",
        poemId: 1,
        part: "kami",
      });
    });

    // 下の句のみ再読 → getAudioClip(metan, polite, poem 1, shimo)
    fireEvent.click(screen.getByRole("button", { name: "下の句" }));
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "metan",
        style: "polite",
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
        probabilityPercent: 25,
        maxCount: null,
        includeAlreadyRead: false,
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
      karafudaSource: "unselectedColor",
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

  it("revealRoleImmediately=false ＋ 競技返し連読で、上の句完了後に Space で返しへ入っても空札表示が伏せ戻らず次札へも漏洩しない", async () => {
    const audios: StubAudio[] = [];
    const kaeshiConcealedSettings: GameSettings = {
      ...createDefaultGameSettings(),
      selectedColors: ["pink"],
      includeJoka: false,
      karafuda: {
        enabled: true,
        preset: "standard",
        probabilityPercent: 25,
        maxCount: null,
        includeAlreadyRead: false,
        revealRoleImmediately: false,
        activateBelowRemaining: null,
        allowedColors: null,
      },
      speech: {
        ...createDefaultGameSettings().speech,
        backend: "embedded",
        voice: "metan",
        readingStyle: "competitive",
        competitiveFlow: "kaeshi",
        kaeshiPauseMs: 500,
      },
    };

    const card1Karafuda: DrawnCard = {
      sequenceNumber: 1,
      poem: POEM_KARAFUDA,
      role: "karafuda",
      karafudaSource: "unselectedColor",
      dynamicKimariji: "ち",
    };
    const card2Target: DrawnCard = {
      sequenceNumber: 2,
      poem: POEM_TARGET,
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "あきの",
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "idle",
        playbackStage: "idle",
        settings: kaeshiConcealedSettings,
      }),
      card1Karafuda,
    );

    const card2Snap = makeSnapshot({
      phase: "playing",
      playbackStage: "idle",
      settings: kaeshiConcealedSettings,
      currentCard: card2Target,
      history: [card1Karafuda],
      progress: {
        drawnTotal: 2,
        totalTargetCards: 20,
        drawnTargetCards: 1,
        remainingTargetCards: 19,
        drawnKarafudaCards: 1,
        karafudaPoolSize: 79,
      },
    });
    mock.spies.nextCard.mockImplementationOnce(() => {
      mock.setCurrentSnapshot(card2Snap);
      return Promise.resolve(card2Snap);
    });

    render(
      <App
        ipcClient={mock.client}
        audioOptions={{
          createAudio: () => {
            const a = new StubAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => `blob:kaeshi-reveal-${String(audios.length)}`,
          revokeObjectUrl: vi.fn(),
        }}
      />,
    );

    await waitFor(() => {
      expect(mock.spies.onSessionUpdated).toHaveBeenCalled();
    });

    // 試合開始 → 1枚目（空札）の上の句再生開始時は伏せ中
    const startBtn = screen.getAllByRole("button", { name: /詠み上げを始める/ })[0];
    expect(startBtn).toBeDefined();
    if (startBtn !== undefined) {
      fireEvent.click(startBtn);
    }
    await waitFor(() => {
      expect(audios.length).toBe(1);
    });
    expect(screen.getByTestId("reading-card").getAttribute("data-role")).toBe(
      "concealed",
    );
    expect(screen.queryByTestId("karafuda-alert")).toBeNull();

    // 上の句完了（completed）で空札が開示される
    act(() => {
      audios[0]?.emitEnded();
    });
    await waitFor(() => {
      expect(screen.getByTestId("reading-card").getAttribute("data-role")).toBe(
        "karafuda",
      );
    });
    expect(screen.getByTestId("karafuda-alert")).toBeTruthy();

    // Space で返し（readingShimoFirst）へ入っても伏せ戻らず空札表示を維持！
    fireEvent.keyDown(window, { code: "Space", key: " " });
    await waitFor(() => {
      expect(mock.spies.setPlaybackStage).toHaveBeenCalledWith(
        "readingShimoFirst",
      );
      expect(audios.length).toBe(2);
    });
    expect(screen.getByTestId("reading-card").getAttribute("data-role")).toBe(
      "karafuda",
    );
    expect(screen.getByTestId("karafuda-alert")).toBeTruthy();

    // 返し完了後の静寂（pauseShimoRepeat）中も伏せ戻らず維持！
    act(() => {
      audios[1]?.emitEnded();
    });
    await waitFor(() => {
      expect(mock.spies.setPlaybackStage).toHaveBeenCalledWith(
        "pauseShimoRepeat",
      );
    });
    expect(screen.getByTestId("reading-card").getAttribute("data-role")).toBe(
      "karafuda",
    );
    expect(screen.getByTestId("karafuda-alert")).toBeTruthy();

    // 再度 Space（スキップ）で2枚目へ遷移すると、2枚目は再び伏せ中で開始（漏洩なし）
    fireEvent.keyDown(window, { code: "Space", key: " " });
    await waitFor(() => {
      expect(screen.getByText(/第 1 番/)).toBeTruthy();
    });
    expect(screen.getByTestId("reading-card").getAttribute("data-role")).toBe(
      "concealed",
    );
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

  it("空札の「指定枚数未満」設定・動的プレビュー・試合中ゲートが現行試合snapshotを参照し次試合draftでズレない", async () => {
    const activeMatchSettings: GameSettings = {
      ...createDefaultGameSettings(),
      selectedColors: ["blue"],
      karafuda: {
        enabled: true,
        preset: "standard",
        probabilityPercent: 25,
        maxCount: null,
        includeAlreadyRead: false,
        revealRoleImmediately: true,
        activateBelowRemaining: 8,
        allowedColors: null,
      },
    };
    const initialPlayingSnap = makeSnapshot({
      phase: "playing",
      playbackStage: "readingKami",
      settings: activeMatchSettings,
      currentCard: {
        sequenceNumber: 5,
        poem: POEM_TARGET,
        role: "target",
        karafudaSource: null,
        dynamicKimariji: "あきの",
      },
      progress: {
        drawnTotal: 5,
        totalTargetCards: 20,
        drawnTargetCards: 5,
        remainingTargetCards: 15,
        drawnKarafudaCards: 0,
        karafudaPoolSize: 80,
      },
    });
    const mock = createMockIpc(initialPlayingSnap);
    // 試合中の updateSettings が現行試合の karafuda 設定を保持して返す挙動を再現
    mock.spies.updateSettings.mockImplementation(() =>
      Promise.resolve(initialPlayingSnap),
    );

    render(<App ipcClient={mock.client} />);

    // 残り15枚 >= 8 → お手つき待機中バッジが表示される
    const gate = await screen.findByTestId("karafuda-gate-status");
    expect(gate.textContent).toContain("お手つき待機中（残り8枚未満で解禁）");

    // プリセット「5枚」を押すと次試合用プレビューは更新されるが、現行試合ゲートは8枚未満のままズレない！
    fireEvent.click(screen.getByRole("button", { name: "5枚" }));
    const preview = screen.getByTestId("karafuda-threshold-preview");
    expect(preview.textContent).toContain("序盤 16枚は本札のみ");
    expect(preview.textContent).toContain("残り 5枚を切った");
    expect(screen.getByTestId("karafuda-gate-status").textContent).toContain(
      "残り8枚未満で解禁",
    );
  });

  it("お手つき札の色指定（重複自動除外）・確率スライダー上限80%・上限枚数をUIから操作できる", async () => {
    const mock = createMockIpc(
      makeSnapshot({
        phase: "idle",
        settings: {
          ...createDefaultGameSettings(),
          selectedColors: ["blue"],
          karafuda: {
            enabled: true,
            preset: "standard",
            probabilityPercent: 25,
            maxCount: null,
            includeAlreadyRead: false,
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

    // 確率スライダーの上限が 80% であること、変更が custom / probabilityPercent へ反映されること
    const probSlider = screen.getByLabelText(/確率スライダー/);
    expect(probSlider.getAttribute("max")).toBe("80");
    fireEvent.change(probSlider, { target: { value: "65" } });
    expect(screen.getByTestId("karafuda-probability-value").textContent).toBe("65%");

    // 色を指定モードへ切替 → 初期状態で未選択4色（ピンク・黄・緑・オレンジ）
    fireEvent.click(screen.getByRole("radio", { name: "色を指定" }));
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe(
      "ピンク・黄・緑・オレンジ",
    );

    // 解除 → 緑のみ選択
    fireEvent.click(screen.getByRole("button", { name: "解除" }));
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe("指定なし");
    const colorPicker = screen.getByTestId("karafuda-color-picker");
    const greenLabel = Array.from(colorPicker.querySelectorAll("label")).find((el) =>
      el.textContent.includes("緑"),
    );
    expect(greenLabel).toBeDefined();
    if (greenLabel !== undefined) {
      fireEvent.click(greenLabel);
    }
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe("緑");

    // 上限枚数入力
    fireEvent.change(screen.getByLabelText(/上限枚数/), {
      target: { value: "6" },
    });

    // 本札側に「緑」を追加すると、空札の色指定から「緑」が自動で外れる
    const colorGroup = screen.getByRole("group", { name: "五色選択" });
    const mainGreenLabel = Array.from(colorGroup.querySelectorAll("label")).find((el) =>
      el.textContent.includes("緑"),
    );
    expect(mainGreenLabel).toBeDefined();
    if (mainGreenLabel !== undefined) {
      fireEvent.click(mainGreenLabel);
    }
    expect(screen.getByTestId("karafuda-color-summary").textContent).toBe("指定なし");
    await waitFor(() => {
      const lastCall =
        mock.spies.updateSettings.mock.calls[
          mock.spies.updateSettings.mock.calls.length - 1
        ];
      expect(lastCall?.[0].karafuda.allowedColors).toEqual([]);
      expect(lastCall?.[0].karafuda.probabilityPercent).toBe(65);
      expect(lastCall?.[0].karafuda.maxCount).toBe(6);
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
      karafudaSource: null,
      dynamicKimariji: "あきの",
    };
    const secondCard: DrawnCard = {
      sequenceNumber: 2,
      poem: POEM_KARAFUDA,
      role: "karafuda",
      karafudaSource: "unselectedColor",
      dynamicKimariji: "ち",
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "readingKami",
        currentCard: firstCard,
        progress: {
          drawnTotal: 1,
          totalTargetCards: 20,
          drawnTargetCards: 1,
          remainingTargetCards: 19,
          drawnKarafudaCards: 0,
          karafudaPoolSize: 80,
        },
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

  it("再セットで同じ歌が空札として複数回履歴に出ても通し番号単位で表示・詳細展開できる", async () => {
    const historyCards: DrawnCard[] = [
      {
        sequenceNumber: 1,
        poem: POEM_KARAFUDA,
        role: "karafuda",
        karafudaSource: "unselectedColor",
        dynamicKimariji: "ち",
      },
      {
        sequenceNumber: 2,
        poem: POEM_TARGET,
        role: "target",
        karafudaSource: null,
        dynamicKimariji: "あきの",
      },
      {
        sequenceNumber: 3,
        poem: POEM_KARAFUDA,
        role: "karafuda",
        karafudaSource: "unselectedColor",
        dynamicKimariji: "ち",
      },
      {
        sequenceNumber: 4,
        poem: POEM_TARGET,
        role: "karafuda",
        karafudaSource: "alreadyRead",
        dynamicKimariji: "あきの",
      },
    ];
    const currentCard: DrawnCard = {
      sequenceNumber: 5,
      poem: {
        ...POEM_TARGET,
        id: 2,
      },
      role: "target",
      karafudaSource: null,
      dynamicKimariji: "はるす",
    };

    const mock = createMockIpc(
      makeSnapshot({
        phase: "playing",
        playbackStage: "completed",
        currentCard,
        history: historyCards,
        progress: {
          drawnTotal: 5,
          totalTargetCards: 20,
          drawnTargetCards: 2,
          remainingTargetCards: 18,
          drawnKarafudaCards: 3,
          karafudaPoolSize: 20,
        },
      }),
    );

    render(<App ipcClient={mock.client} />);
    await screen.findByTestId("reading-card");

    // 履歴ドロワーを開く
    fireEvent.click(screen.getByRole("button", { name: /履歴/ }));
    const historyDialog = await screen.findByRole("dialog", { name: "読み上げ履歴" });
    expect(within(historyDialog).getByText("計 4枚")).toBeTruthy();
    expect(within(historyDialog).getByText("お手つき 3")).toBeTruthy();

    // 同じ歌（17番）の #1 と #3 が別エントリとして描画され、#3 だけを展開できる
    const entry3 = within(historyDialog).getByRole("button", { name: /#3/ });
    const entry1 = within(historyDialog).getByRole("button", { name: /#1/ });
    expect(entry1.getAttribute("aria-expanded")).toBe("false");
    expect(entry3.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(entry3);
    expect(entry3.getAttribute("aria-expanded")).toBe("true");
    expect(entry1.getAttribute("aria-expanded")).toBe("false");
  });

  it("波音リツをクイック切替・サイドバーから選択でき、ヒント文・試し聞き・開始時クリップが ritsu で連動する", async () => {
    const mock = createMockIpc();
    const audios: StubAudio[] = [];
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    render(
      <App
        ipcClient={mock.client}
        audioOptions={{
          createAudio: () => {
            const a = new StubAudio();
            audios.push(a);
            return a;
          },
          createObjectUrl: () => {
            const url = `blob:ritsu-ui-${String(createdUrls.length + 1)}`;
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

    // 下部ライブバーの「リツ」クイック切替
    fireEvent.click(screen.getByRole("button", { name: "リツ" }));
    expect(screen.getByTestId("idle-reading-mode").textContent).toContain(
      "波音リツ・丁寧",
    );

    // 詠み手・速度タブで「波音リツ」ラジオ選択状態と競技リズムヒント文を確認
    fireEvent.click(screen.getByRole("tab", { name: "詠み手・速度" }));
    const ritsuRadio = screen.getByRole("radio", { name: /波音リツ/ });
    expect(ritsuRadio.getAttribute("aria-checked")).toBe("true");

    // 丁寧読み → 競技リズムへ切替すると波音リツ歌唱専用モデルのヒント文になる
    fireEvent.click(screen.getByRole("radio", { name: "競技リズム" }));
    expect(
      screen.getByText("競技かるた風の節回し・下の句余韻（波音リツ歌唱専用モデル合成）"),
    ).toBeTruthy();

    // 試し聞きが ritsu + competitive で呼ばれる
    fireEvent.click(screen.getByRole("button", { name: "試し聞き" }));
    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "joka",
        voice: "ritsu",
        style: "competitive",
        part: "kami",
      });
    });
    audios[0]?.emitEnded();

    // 他話者へ切り替えるとヒント文が教師ハミング合成表記へ戻る
    fireEvent.click(screen.getByRole("radio", { name: /四国めたん/ }));
    expect(
      screen.getByText("競技かるた風の節回し・下の句余韻（波音リツ教師ハミング合成）"),
    ).toBeTruthy();

    // サイドバーから再度「波音リツ」を選び、試合開始すると ritsu 音声を取得
    fireEvent.click(ritsuRadio);
    const startBtns = screen.getAllByRole("button", { name: /詠み上げを始める/ });
    const heroStart = startBtns[0];
    expect(heroStart).toBeDefined();
    if (heroStart !== undefined) {
      fireEvent.click(heroStart);
    }

    await waitFor(() => {
      expect(mock.spies.getAudioClip).toHaveBeenCalledWith({
        kind: "poem",
        voice: "ritsu",
        style: "competitive",
        poemId: 1,
        part: "kami",
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "リセット" }));
    await waitFor(() => {
      expect(revokedUrls).toEqual(createdUrls);
    });
  });
});
