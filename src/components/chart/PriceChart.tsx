"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@/lib/types";
import { ema, sma } from "@/lib/indicators";
import type { SignalAnalysis } from "@/lib/signals";

type IndicatorKey = "ma20" | "ma50" | "ema12" | "volume";

const VISIBLE_CANDLES = 120;
const MAX_SIGNAL_MARKERS = 3;
const BEIJING_TZ = "Asia/Shanghai";

function toDate(time: Time): Date | null {
  if (typeof time === "number") return new Date(time * 1000);
  if (typeof time === "string") {
    const date = new Date(time);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (time && typeof time === "object" && "year" in time) {
    return new Date(Date.UTC(time.year, time.month - 1, time.day));
  }
  return null;
}

function formatBeijingTick(time: Time, tickMarkType: TickMarkType): string | null {
  const date = toDate(time);
  if (!date) return null;

  const base: Intl.DateTimeFormatOptions = { timeZone: BEIJING_TZ };
  switch (tickMarkType) {
    case TickMarkType.Year:
      return new Intl.DateTimeFormat("zh-CN", { ...base, year: "numeric" }).format(date);
    case TickMarkType.Month:
      return new Intl.DateTimeFormat("zh-CN", { ...base, year: "2-digit", month: "2-digit" }).format(
        date,
      );
    case TickMarkType.DayOfMonth:
      return new Intl.DateTimeFormat("zh-CN", { ...base, month: "2-digit", day: "2-digit" }).format(
        date,
      );
    case TickMarkType.Time:
      return new Intl.DateTimeFormat("zh-CN", {
        ...base,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(date);
    case TickMarkType.TimeWithSeconds:
      return new Intl.DateTimeFormat("zh-CN", {
        ...base,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).format(date);
    default:
      return null;
  }
}

function formatBeijingCrosshair(time: Time): string {
  const date = toDate(time);
  if (!date) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: BEIJING_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function applyIndicators(
  candles: Candle[],
  indicators: IndicatorKey[],
  refs: {
    volume: ISeriesApi<"Histogram"> | null;
    ma20: ISeriesApi<"Line"> | null;
    ma50: ISeriesApi<"Line"> | null;
    ema12: ISeriesApi<"Line"> | null;
  },
) {
  if (indicators.includes("volume") && refs.volume) {
    refs.volume.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color:
          c.close >= c.open
            ? "rgba(46, 230, 166, 0.45)"
            : "rgba(255, 77, 109, 0.45)",
      })),
    );
  } else {
    refs.volume?.setData([]);
  }

  if (indicators.includes("ma20") && refs.ma20) {
    refs.ma20.setData(sma(candles, 20) as never);
  } else {
    refs.ma20?.setData([]);
  }

  if (indicators.includes("ma50") && refs.ma50) {
    refs.ma50.setData(sma(candles, 50) as never);
  } else {
    refs.ma50?.setData([]);
  }

  if (indicators.includes("ema12") && refs.ema12) {
    refs.ema12.setData(ema(candles, 12) as never);
  } else {
    refs.ema12?.setData([]);
  }
}

function toMarkers(analysis: SignalAnalysis | null): SeriesMarker<UTCTimestamp>[] {
  if (!analysis) return [];
  return analysis.signals.slice(-MAX_SIGNAL_MARKERS).map((signal) => {
    if (signal.kind === "short") {
      return {
        time: signal.time as UTCTimestamp,
        position: "aboveBar",
        shape: "arrowDown",
        color: "#FF4D6D",
        text: "Short",
      };
    }
    return {
      time: signal.time as UTCTimestamp,
      position: "belowBar",
      shape: "circle",
      color: "#2EE6A6",
      text: "Bounce",
    };
  });
}

export function PriceChart({
  candles,
  indicators,
  dataVersion,
  analysis,
  showSignals,
}: {
  candles: Candle[];
  indicators: IndicatorKey[];
  dataVersion: number;
  analysis: SignalAnalysis | null;
  showSignals: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ma20Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const ma50Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const ema12Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<UTCTimestamp> | null>(null);
  const levelLinesRef = useRef<IPriceLine[]>([]);
  const lastVersionRef = useRef<number>(-1);
  const lastCountRef = useRef<number>(0);
  const lastTimeRef = useRef<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8B9BB0",
        fontFamily: "var(--font-mono), ui-monospace, monospace",
      },
      localization: {
        locale: "zh-CN",
        timeFormatter: formatBeijingCrosshair,
      },
      grid: {
        vertLines: { color: "rgba(36, 48, 65, 0.55)" },
        horzLines: { color: "rgba(36, 48, 65, 0.55)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(46, 230, 166, 0.35)", labelBackgroundColor: "#151D27" },
        horzLine: { color: "rgba(46, 230, 166, 0.35)", labelBackgroundColor: "#151D27" },
      },
      rightPriceScale: {
        borderColor: "#243041",
      },
      timeScale: {
        borderColor: "#243041",
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: formatBeijingTick,
      },
    });

    const candlesSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#2EE6A6",
      downColor: "#FF4D6D",
      borderUpColor: "#2EE6A6",
      borderDownColor: "#FF4D6D",
      wickUpColor: "#2EE6A6",
      wickDownColor: "#FF4D6D",
    });

    const volumeSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        priceLineVisible: false,
        lastValueVisible: false,
      },
      1,
    );
    chart.panes()[1]?.setHeight(100);

    const ma20 = chart.addSeries(LineSeries, {
      color: "#F5C542",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const ma50 = chart.addSeries(LineSeries, {
      color: "#5B8CFF",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const ema12 = chart.addSeries(LineSeries, {
      color: "#C084FC",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    markersRef.current = createSeriesMarkers<UTCTimestamp>(
      candlesSeries as ISeriesApi<"Candlestick", UTCTimestamp>,
      [],
    );

    chartRef.current = chart;
    candleSeriesRef.current = candlesSeries;
    volumeSeriesRef.current = volumeSeries;
    ma20Ref.current = ma20;
    ma50Ref.current = ma50;
    ema12Ref.current = ema12;

    return () => {
      for (const line of levelLinesRef.current) {
        candlesSeries.removePriceLine(line);
      }
      levelLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ma20Ref.current = null;
      ma50Ref.current = null;
      ema12Ref.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!candleSeriesRef.current || dataVersion === lastVersionRef.current) return;
    lastVersionRef.current = dataVersion;
    lastCountRef.current = candles.length;
    lastTimeRef.current = candles.at(-1)?.time ?? null;

    candleSeriesRef.current.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    applyIndicators(candles, indicators, {
      volume: volumeSeriesRef.current,
      ma20: ma20Ref.current,
      ma50: ma50Ref.current,
      ema12: ema12Ref.current,
    });

    const timeScale = chartRef.current?.timeScale();
    if (timeScale && candles.length) {
      const from = Math.max(0, candles.length - VISIBLE_CANDLES);
      timeScale.setVisibleLogicalRange({ from, to: candles.length - 1 });
    }
  }, [candles, dataVersion, indicators]);

  useEffect(() => {
    if (!candleSeriesRef.current || !candles.length) return;
    if (dataVersion !== lastVersionRef.current) return;

    const last = candles[candles.length - 1];
    const prevCount = lastCountRef.current;
    const prevTime = lastTimeRef.current;
    const countDelta = candles.length - prevCount;
    // 仅末棒更新或顺延一根时用 update；序列被整段替换/错接时改走 setData
    const incremental =
      (countDelta === 0 && last.time === prevTime) ||
      (countDelta === 1 && prevTime !== null && last.time >= prevTime);

    if (!incremental) {
      lastCountRef.current = candles.length;
      lastTimeRef.current = last.time;
      candleSeriesRef.current.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      );
    } else {
      lastCountRef.current = candles.length;
      lastTimeRef.current = last.time;
      candleSeriesRef.current.update({
        time: last.time as UTCTimestamp,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
      });
    }

    applyIndicators(candles, indicators, {
      volume: volumeSeriesRef.current,
      ma20: ma20Ref.current,
      ma50: ma50Ref.current,
      ema12: ema12Ref.current,
    });
  }, [candles, dataVersion, indicators]);

  // 信号标记 + 支撑阻力线
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series || !markersRef.current) return;

    markersRef.current.setMarkers(showSignals ? toMarkers(analysis) : []);

    for (const line of levelLinesRef.current) {
      series.removePriceLine(line);
    }
    levelLinesRef.current = [];

    if (!showSignals || !analysis) return;

    levelLinesRef.current = analysis.levels.map((level) =>
      series.createPriceLine({
        price: level.price,
        color: level.kind === "support" ? "rgba(46, 230, 166, 0.85)" : "rgba(255, 77, 109, 0.85)",
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: level.kind === "support" ? "支撑" : "阻力",
      }),
    );
  }, [analysis, showSignals, dataVersion, candles.length]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full min-h-[52vh] touch-none sm:min-h-[420px]"
    />
  );
}
