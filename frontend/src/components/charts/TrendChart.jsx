import { useState } from 'react'
import { Maximize2 } from 'lucide-react'
import ReactEChartsCore from 'echarts-for-react/lib/core'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import Modal from '../ui/Modal'

// Register only the pieces ECharts needs for a line chart. This keeps the
// production bundle far smaller than importing the whole library.
echarts.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent,
  DataZoomComponent,
  CanvasRenderer,
])

/** Reusable time-series chart powered by Apache ECharts, with an expand button. */
export default function TrendChart({
  title, series = [], height = 280, unit, xField = 'time', axisType = 'time',
  yMin, yMax, yStep,
}) {
  const [expanded, setExpanded] = useState(false)

  const buildOption = (chartHeight) => ({
    title: title ? { text: title, textStyle: { fontSize: 13, fontWeight: 600 } } : undefined,
    tooltip: { trigger: 'axis' },
    legend: { top: title ? 28 : 0, type: 'scroll' },
    grid: { left: 55, right: 20, top: title ? 65 : 40, bottom: 35 },
    xAxis: {
      type: axisType,
      axisLabel: {
        fontSize: 10,
        ...(axisType === 'value' ? { formatter: (value) => `${value}h` } : {}),
      },
      ...(axisType === 'value' ? { name: 'Elapsed time' } : {}),
    },
    yAxis: {
      type: 'value',
      name: unit || '',
      // The y-axis always starts at zero unless a custom minimum is provided.
      scale: false,
      min: yMin !== undefined ? yMin : 0,
      ...(yMax !== undefined ? { max: yMax } : {}),
      ...(yStep !== undefined ? { interval: yStep } : {}),
      axisLabel: { fontSize: 10 },
    },
    dataZoom: [{ type: 'inside' }],
    series: series.map((item) => ({
      name: item.name || item.code,
      type: 'line',
      showSymbol: false,
      smooth: true,
      connectNulls: false,
      data: (item.points || []).map((point) => [point[xField], point.value]),
    })),
  })
  const option = buildOption(height)

  if (series.every((item) => !item.points?.length)) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        No data for the selected filters
      </div>
    )
  }

  return (
    <>
      <div className="relative">
        <div className="absolute right-1 top-1 z-10">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Expand chart"
            title="Expand chart"
          >
            <Maximize2 size={16} />
          </button>
        </div>
        <ReactEChartsCore echarts={echarts} option={option} style={{ height }} notMerge />
      </div>
      {expanded && (
        <Modal
          title={title || 'Chart'}
          description="Use the mouse wheel or drag to zoom the time axis."
          onClose={() => setExpanded(false)}
          wide
        >
          <ReactEChartsCore
            echarts={echarts}
            option={buildOption(520)}
            style={{ height: 520 }}
            notMerge
          />
        </Modal>
      )}
    </>
  )
}
