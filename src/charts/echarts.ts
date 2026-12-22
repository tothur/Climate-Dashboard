import { init, use } from "echarts/core";
import { CustomChart, LineChart, BarChart } from "echarts/charts";
import { AriaComponent, GridComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

use([LineChart, BarChart, CustomChart, GridComponent, TooltipComponent, AriaComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent, CanvasRenderer]);

export { init };
