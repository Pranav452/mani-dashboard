'use client'

import { airlineFromRow } from "@/lib/airlines"
import { useMemo, useState, useEffect, useRef } from 'react'
import { useSession } from 'next-auth/react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Input } from "@/components/ui/input"
import { ShipmentDrawer } from "@/components/ShipmentDrawer"
import Link from "next/link"
import dynamic from "next/dynamic"
import { useShipments } from '@/components/ShipmentContext'
import Snowfall from 'react-snowfall'
import { FullScreenCardModal } from '@/components/FullScreenCardModal'
import { getFullScreenTitle, getFullScreenDescription, renderFullScreenChart, renderFullScreenDetails } from '@/components/dashboard/FullScreenContent'
import { SlowestShipmentsView } from '@/components/SlowestShipmentsView'
import { SlowestShipmentsTable } from '@/components/SlowestShipmentsTable'
import { ContainerStatusView } from '@/components/ContainerStatusView'
import { ContainerStatusTable } from '@/components/ContainerStatusTable'
import { HawbTrackingTable } from '@/components/HawbTrackingTable'
import { AirLanesTable } from '@/components/AirLanesTable'
import { Maximize2 } from 'lucide-react'

const Map = dynamic(() => import("@/components/ui/map").then(mod => ({ default: mod.Map })), {
  ssr: false,
  loading: () => <div className="h-[400px] flex items-center justify-center bg-slate-50 rounded-lg"><span className="text-slate-400 text-sm">Loading map...</span></div>
})
import { format, differenceInDays } from "date-fns"
import { Ship, Box, Anchor, Layers, Container, MapPin, Clock, MoreVertical, ArrowUpRight, ArrowDownRight, DollarSign, Leaf, TrendingUp, TrendingDown, Activity, Users, Calendar as CalendarIcon, FilterX, Search, Download, Snowflake, Info, Plane, PlaneTakeoff, PlaneLanding, Wind } from "lucide-react"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, PieChart, Pie, Cell, AreaChart, Area, Legend, LineChart, Line } from "recharts"
import { cn } from "@/lib/utils"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

// Import Logic
import { parseDateValue } from "@/lib/dashboard-logic"
import { cleanNum, getValidDate, getComputedMode, generateFinancials, generateEmissions, filterData, calculateTransitStats, calculateLinerStats } from "@/lib/dashboard-logic"

// Import Shadcn Chart Components
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from "@/components/ui/chart"
import { ModeToggle } from "@/components/mode-toggle"
import { Navbar } from "@/components/Navbar"
import { Footer } from "@/components/footer"
import { HeroOverview } from '@/components/dashboard/HeroOverview'
import { VolumeSection } from '@/components/dashboard/VolumeSection'
import { TransitSection } from '@/components/dashboard/TransitSection'
import { OriginsSection } from '@/components/dashboard/OriginsSection'
import { CarriersSection } from '@/components/dashboard/CarriersSection'
import { PatternsSection } from '@/components/dashboard/PatternsSection'
import { RoutingSection } from '@/components/dashboard/RoutingSection'
import { AirSection } from '@/components/dashboard/AirSection'


// --- HELPER: Smart Carrier Logic (The Fix) ---
// Carrier = liner (sea) or airline (air: AIRLINENAME / AIRLINECD / MAWB prefix). Never the client name.
const getCarrier = (row: any) => {
  const liner = String(row.LINER_NAME ?? "").trim()
  if (liner && liner !== "0") return liner;
  return airlineFromRow(row) ?? "Unknown";
}

type LegKey = 'pickupToArrival' | 'pickupToDelivery' | 'depToArrival' | 'depToDelivery'

const formatLegChange = (days: number) => `${days >= 0 ? '+' : ''}${days.toFixed(1)}d`
const formatLegPct = (pct: number) => `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`

const getLegDeltaClass = (deltaDays: number) =>
  cn(
    "inline-flex items-center gap-1 font-medium tabular-nums",
    deltaDays > 0
      ? "text-red-600 dark:text-red-400"
      : deltaDays < 0
        ? "text-emerald-600 dark:text-emerald-400"
        : "text-slate-600 dark:text-slate-300"
  )

// Helper component for metric labels with info tooltips
function MetricLabel({ 
  label, 
  tooltip, 
  className = "" 
}: { 
  label: string
  tooltip: string
  className?: string 
}) {
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <span>{label}</span>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Info className="w-3 h-3 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-400 cursor-help" />
          </TooltipTrigger>
          <TooltipContent className="max-w-xs text-[10px] leading-tight p-2">
            <p className="text-[10px]">{tooltip}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  )
}

const LegDelta = ({ has, days, pct }: { has: boolean; days: number; pct: number }) => {
  if (!has) return <span className="font-medium text-slate-500 dark:text-slate-400">N/A</span>

  return (
    <span className={getLegDeltaClass(days)}>
      {days > 0 ? (
        <ArrowUpRight className="w-3 h-3" />
      ) : days < 0 ? (
        <ArrowDownRight className="w-3 h-3" />
      ) : null}
      {formatLegChange(days)} <span className="text-slate-500 dark:text-slate-400">({formatLegPct(pct)})</span>
    </span>
  )
}

// --- HELPER: Office mapping by Port of Loading ---
const getOffice = (pol: string) => {
  if (!pol) return 'Unknown'
  const p = pol.toUpperCase()
  if (['DEL', 'NH1', 'ICD'].includes(p)) return 'Delhi'
  if (['BOM', 'NH2', 'JNPT', 'MUM'].includes(p)) return 'Mumbai'
  if (['MAA', 'CHN'].includes(p)) return 'Chennai'
  if (['BLR'].includes(p)) return 'Bangalore'
  if (['CCU', 'KH1'].includes(p)) return 'Kolkata'
  return 'Other'
}

// --- HELPER: Port Code to Coordinates (Common ports lookup) ---
const PORT_COORDS: Record<string, [number, number]> = {
  'SIN': [1.2897, 103.8501], // Singapore
  'HKG': [22.3193, 114.1694], // Hong Kong
  'SHG': [31.2304, 121.4737], // Shanghai
  'SHA': [31.2304, 121.4737], // Shanghai (alt)
  'CNSHA': [31.2304, 121.4737], // Shanghai (full)
  'NGB': [29.8683, 121.5440], // Ningbo
  'CNNGB': [29.8683, 121.5440], // Ningbo (full)
  'QIN': [36.0671, 120.3826], // Qingdao
  'CNQIN': [36.0671, 120.3826], // Qingdao (full)
  'TYO': [35.6762, 139.6503], // Tokyo
  'JPTYO': [35.6762, 139.6503], // Tokyo (full)
  'OSA': [34.6937, 135.5023], // Osaka
  'JPOSA': [34.6937, 135.5023], // Osaka (full)
  'LAX': [33.9416, -118.4085], // Los Angeles
  'USLAX': [33.9416, -118.4085], // Los Angeles (full)
  'NYC': [40.7128, -74.0060], // New York
  'USNYC': [40.7128, -74.0060], // New York (full)
  'LON': [51.5074, -0.1278], // London
  'GBLON': [51.5074, -0.1278], // London (full)
  'ROT': [51.9225, 4.4772], // Rotterdam
  'NLROT': [51.9225, 4.4772], // Rotterdam (full)
  'HAM': [53.5511, 9.9937], // Hamburg
  'DEHAM': [53.5511, 9.9937], // Hamburg (full)
  'DXB': [25.2048, 55.2708], // Dubai
  'AEDXB': [25.2048, 55.2708], // Dubai (full)
  'JED': [21.4858, 39.1925], // Jeddah
  'SAJED': [21.4858, 39.1925], // Jeddah (full)
  'BOM': [19.0760, 72.8777], // Mumbai
  'INBOM': [19.0760, 72.8777], // Mumbai (full)
  'CHN': [22.3193, 114.1694], // Chennai
  'INCHN': [22.3193, 114.1694], // Chennai (full)
  'MEL': [-37.8136, 144.9631], // Melbourne
  'AUMEL': [-37.8136, 144.9631], // Melbourne (full)
  'SYD': [-33.8688, 151.2093], // Sydney
  'AUSYD': [-33.8688, 151.2093], // Sydney (full)
  'JKT': [-6.2088, 106.8456], // Jakarta
  'IDJKT': [-6.2088, 106.8456], // Jakarta (full)
  'BKK': [13.7563, 100.5018], // Bangkok
  'THBKK': [13.7563, 100.5018], // Bangkok (full)
  'KUL': [3.1390, 101.6869], // Kuala Lumpur
  'MYKUL': [3.1390, 101.6869], // Kuala Lumpur (full)
  'TPE': [25.0330, 121.5654], // Taipei
  'TWTPE': [25.0330, 121.5654], // Taipei (full)
  'ICN': [37.5665, 126.9780], // Incheon
  'KRICN': [37.5665, 126.9780], // Incheon (full)
  'PNH': [11.5564, 104.9282], // Phnom Penh
  'KHPNH': [11.5564, 104.9282], // Phnom Penh (full)
  'HAN': [21.0285, 105.8542], // Hanoi
  'VNHAN': [21.0285, 105.8542], // Hanoi (full)
  'SGN': [10.8231, 106.6297], // Ho Chi Minh City
  'VNSGN': [10.8231, 106.6297], // Ho Chi Minh City (full)
  'MNL': [14.5995, 120.9842], // Manila
  'PHMNL': [14.5995, 120.9842], // Manila (full)
  'SGP': [1.2897, 103.8501], // Singapore (alt)
  'SGSIN': [1.2897, 103.8501], // Singapore (full)
  'HKHKG': [22.3193, 114.1694], // Hong Kong (full)
  // Actual port codes from data
  'NH1': [28.6139, 77.2090], // Delhi/Noida area (India)
  'TRN': [19.0760, 72.8777], // Possibly Thane/Mumbai area
  'DEL': [28.6139, 77.2090], // Delhi (India)
  '600': [28.6139, 77.2090], // Possibly Delhi area code
  'KH1': [22.5726, 88.3639], // Kolkata (India)
  'CGP': [22.5726, 88.3639], // Chittagong port (Bangladesh) or Kolkata
  'MAA': [13.0827, 80.2707], // Chennai/Madras (India)
  'DAC': [23.8103, 90.4125], // Dhaka (Bangladesh)
  'KHI': [24.8607, 67.0011], // Karachi (Pakistan)
  'BLR': [12.9716, 77.5946], // Bangalore (India)
  'LHE': [31.5497, 74.3436], // Lahore (Pakistan)
  'MUM': [19.0760, 72.8777], // Mumbai (India)
  'MD2': [19.0760, 72.8777], // Mumbai variant
  'COC': [9.9312, 76.2673], // Cochin (India)
  'SZX': [22.5431, 114.0579], // Shenzhen (China)
  'NHA': [19.0176, 73.1107], // Navi Mumbai (India)
  'CQF': [50.6292, 3.0573], // Calais (France)
  'AMD': [23.0225, 72.5714], // Ahmedabad (India)
  'ANR': [51.2194, 4.4025], // Antwerp (Belgium)
  'LIL': [50.6292, 3.0573], // Lille (France)
  'CH2': [51.5074, -0.1278], // Possibly London area
  'PAR': [48.8566, 2.3522], // Paris (France)
  'RTM': [51.9225, 4.4772], // Rotterdam (Netherlands)
  'LI1': [50.6292, 3.0573], // Lille variant
  'CD6': [51.5074, -0.1278], // Possibly London code
  'GOA': [15.2993, 74.1240], // Goa (India)
  'VLC': [39.4699, -0.3774], // Valencia (Spain)
  'WAW': [52.2297, 21.0122], // Warsaw (Poland)
  'GT0': [51.5074, -0.1278], // Possibly UK code
  'MRS': [43.2965, 5.3698], // Marseille (France)
  'FEL': [51.5074, -0.1278], // Possibly UK code
  'GY1': [51.5074, -0.1278], // Possibly UK code
  'PR1': [51.5074, -0.1278], // Possibly UK code
  'DKR': [14.7167, -17.4677], // Dakar (Senegal)
}

const getPortCoords = (portCode: string): [number, number] | null => {
  if (!portCode) return null
  const code = portCode.toUpperCase().trim().replace(/[^A-Z0-9]/g, '')
  if (!code) return null
  
  // Direct match
  if (PORT_COORDS[code]) return PORT_COORDS[code]
  
  // Try first 3 characters (common port code format)
  if (code.length >= 3) {
    const shortCode = code.substring(0, 3)
    if (PORT_COORDS[shortCode]) return PORT_COORDS[shortCode]
  }
  
  // Try last 3 characters (sometimes country prefix)
  if (code.length > 3) {
    const last3 = code.substring(code.length - 3)
    if (PORT_COORDS[last3]) return PORT_COORDS[last3]
  }
  
  // Try removing country prefix (e.g., CNSHA -> SHA)
  if (code.length > 3 && code.match(/^[A-Z]{2}[A-Z0-9]+$/)) {
    const withoutPrefix = code.substring(2)
    if (PORT_COORDS[withoutPrefix]) return PORT_COORDS[withoutPrefix]
  }
  
  // Try common variations
  const variations: Record<string, string> = {
    'SHANGHAI': 'SHG',
    'SINGAPORE': 'SIN',
    'HONGKONG': 'HKG',
    'HONG KONG': 'HKG',
    'NINGBO': 'NGB',
    'QINGDAO': 'QIN',
    'TOKYO': 'TYO',
    'OSAKA': 'OSA',
    'LOSANGELES': 'LAX',
    'LOS ANGELES': 'LAX',
    'NEWYORK': 'NYC',
    'NEW YORK': 'NYC',
    'LONDON': 'LON',
    'ROTTERDAM': 'ROT',
    'HAMBURG': 'HAM',
    'DUBAI': 'DXB',
    'JEDDAH': 'JED',
    'MUMBAI': 'BOM',
    'CHENNAI': 'CHN',
    'MELBOURNE': 'MEL',
    'SYDNEY': 'SYD',
    'JAKARTA': 'JKT',
    'BANGKOK': 'BKK',
    'KUALALUMPUR': 'KUL',
    'KUALA LUMPUR': 'KUL',
    'TAIPEI': 'TPE',
    'INCHEON': 'ICN',
    'PHNOMPENH': 'PNH',
    'PHNOM PENH': 'PNH',
    'HANOI': 'HAN',
    'HOCHIMINH': 'SGN',
    'HO CHI MINH': 'SGN',
    'MANILA': 'MNL',
  }
  const normalized = code.replace(/[^A-Z]/g, '')
  if (variations[normalized]) {
    return PORT_COORDS[variations[normalized]] || null
  }
  return null
}

type ShipmentRecord = {
  [key: string]: any;
  _date?: Date | null;
  _mode?: string;
  _carrier?: string;
  _office?: string;
}

type DashboardProps = {
  data: {
    rawShipments: any[];
    kpiTotals: any;
    monthlyStats: any[];
    avgTransit: any;
    monthlyAvgTransit?: any[];
    extremes: any;
    onTime: any;
    monthlyOnTime: any[];
    transitBreakdown: any;
    originModeTEU?: any[];
    linerBreakdown?: any[];
    departToLastDelivery?: any;
    monthlyDepartToLastDelivery?: any[];
    linerOnTimePerformance?: any[];
    routePerformance?: any[];
    delayDistribution?: any[];
    containerSizeImpact?: any[];
    clientPerformance?: any[];
    weekOfMonthPattern?: any[];
    shipmentStatusBreakdown?: any[];
    slowestShipments?: any[];
    airlinePerformance?: any[];
    metadata?: any;
    clientGroups?: any[];
    co2Summary?: any[];
    monthlyCO2?: any[];
  } | null
}

export default function Dashboard({ data }: DashboardProps) {
  // If data is null (loading or error), handle gracefully
  if (!data) return <div className="p-10 text-center">Loading Data...</div>

  const { 
    rawShipments, 
    kpiTotals, 
    monthlyStats, 
    avgTransit, 
    monthlyAvgTransit = [],
    extremes, 
    onTime, 
    monthlyOnTime,
    transitBreakdown,
    originModeTEU = [],
    linerBreakdown = [],
    departToLastDelivery = {},
    monthlyDepartToLastDelivery = [],
    linerOnTimePerformance = [],
    routePerformance = [],
    delayDistribution = [],
    containerSizeImpact = [],
    clientPerformance = [],
    weekOfMonthPattern = [],
    shipmentStatusBreakdown = [],
    slowestShipments = [],
    airlinePerformance = [],
    metadata = {},
    clientGroups = [],
    co2Summary = [],
    monthlyCO2 = [],
  } = data

  const { data: session } = useSession()
  const { filters, setFilters, loading, applyFilters } = useShipments()
  const username = session?.user?.email || session?.user?.name || 'User'
  const [trendMetric, setTrendMetric] = useState<"weight" | "teu" | "cbm" | "shipments">("weight")
  const [compareEnabled, setCompareEnabled] = useState<boolean>(true)
  const [selectedRecord, setSelectedRecord] = useState<any | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [showWhatsNew, setShowWhatsNew] = useState(false)
  useEffect(() => {
    try { setShowWhatsNew(localStorage.getItem('mp-whatsnew-2.0') !== 'dismissed') } catch { setShowWhatsNew(true) }
  }, [])
  const dismissWhatsNew = () => {
    setShowWhatsNew(false)
    try { localStorage.setItem('mp-whatsnew-2.0', 'dismissed') } catch {}
  }
  const [searchQuery, setSearchQuery] = useState("")
  const [drilldowns, setDrilldowns] = useState<Record<string, boolean>>({})
  const [showSnow, setShowSnow] = useState(false)
  const [fullScreenCard, setFullScreenCard] = useState<{ type: string; data: any } | null>(null)
  const [hawbStatusFilter, setHawbStatusFilter] = useState<string>("ALL")
  const [dateRange, setDateRange] = useState<{ from: Date | undefined; to: Date | undefined }>({
    from: filters.dateFrom ? parseYYYYMMDD(filters.dateFrom) : undefined,
    to: filters.dateTo ? parseYYYYMMDD(filters.dateTo) : undefined
  })
  
  // State to track the mode that has ACTUALLY been applied via the button
  const [appliedMode, setAppliedMode] = useState<string | null>(filters.mode || null)

  // Helper to parse YYYYMMDD string to Date
  function parseYYYYMMDD(dateStr: string): Date | undefined {
    if (!dateStr || dateStr.length !== 8) return undefined
    const year = parseInt(dateStr.substring(0, 4))
    const month = parseInt(dateStr.substring(4, 6)) - 1
    const day = parseInt(dateStr.substring(6, 8))
    return new Date(year, month, day)
  }

  // Helper to format Date to YYYYMMDD
  function formatYYYYMMDD(date: Date | undefined): string | null {
    if (!date) return null
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}${month}${day}`
  }

  // Handle apply filters - updates filters and then applies them
  const handleApplyFilters = async () => {
    const updatedFilters = {
      ...filters,
      dateFrom: formatYYYYMMDD(dateRange.from),
      dateTo: formatYYYYMMDD(dateRange.to)
    }
    setFilters(updatedFilters)
    setAppliedMode(updatedFilters.mode || null) // Sync the applied mode
    // Apply filters with the updated values directly
    await applyFilters(updatedFilters)
  }

  const handleModeChange = (mode: string) => {
    setFilters({
      ...filters,
      mode: mode === 'ALL' ? null : mode
    })
  }

  const handleClientChange = (client: string) => {
    setFilters({
      ...filters,
      client: client === 'ALL' ? null : client
    })
  }

  const handleOfficeChange = (office: string) => {
    setFilters({
      ...filters,
      office: office === 'ALL' ? null : office
    })
  }

  const handleReset = () => {
    const resetFilters = {
      mode: null,
      client: null,
      dateFrom: null,
      dateTo: null,
      office: null
    }
    setFilters(resetFilters)
    setDateRange({ from: undefined, to: undefined })
    setSearchQuery("")
  }

  const handleExport = () => {
    if (!rawShipments?.length) return
    
    const headers = ["JOBNO", "MODE", "PROVIDER", "CARRIER", "POL", "POD", "ETD", "ATD", "ATA", "DELIVERY", "WEIGHT_KG", "TEU", "CBM", "DIRECT_VESSEL", "VESSEL", "MAWB", "STATUS"]
    
    const csvContent = [
      headers.join(","),
      ...rawShipments.map(row => [
        row.JOBNO || "",
        row.MODE || "",
        `"${(row.CONNAME || "").replace(/"/g, '""')}"`,
        `"${(row.LINER_NAME || "").replace(/"/g, '""')}"`,
        row.POL || "",
        row.POD || "",
        row.ETD || "",
        row.ATD || "",
        row.ATA || "",
        row.DELIVERY || "",
        row.CONT_GRWT || 0,
        row.CONT_TEU || 0,
        row.CONT_CBM || 0,
        row.DIRECTVSL === "YES" ? "DIRECT" : row.DIRECTVSL === "NO" ? "TRANSSHIPPED" : "",
        `"${String(row.VSL_NAME || row.CONT_VESSEL || "").replace(/"/g, '""')}"`,
        row.MAWBNO || row.CONTMAWB || "",
        `"${String(row.SHPTSTATUS || "").replace(/"/g, '""')}"`
      ].join(","))
    ].join("\n")
    
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5)
    link.download = `dashboard_export_${timestamp}.csv`
    link.click()
  }

  const toggleDrilldown = (key: string) => {
    setDrilldowns(prev => ({ ...prev, [key]: !prev[key] }))
  }

  // --- 1. PARSE DATA (NO FILTERING - SP ALREADY FILTERED) ---
  const parsedData = useMemo<ShipmentRecord[]>(() => {
    // Safety check if rawShipments is missing
    if (!rawShipments || !Array.isArray(rawShipments)) return [];

    return rawShipments.map(row => {
      const mode = getComputedMode(row);
      const financials = generateFinancials(row); // Inject Mock Money
      const environment = generateEmissions(row); // Inject Mock CO2

      return {
        ...row,
        // FIX: Trim the provider name to ensure matching works
        CONNAME: (row.CONNAME || "Unknown").trim(),
        _date: getValidDate(row),
        _mode: mode, // We use this new _mode for everything
        _carrier: getCarrier(row), // NEW: Uses smart fallback
        _office: getOffice(row.POL),
        _teu: cleanNum(row.CONT_TEU) || 0, // Use direct TEU from database
        _financials: financials,
        _env: environment
      }
    })
  }, [rawShipments])

  // --- 2. DATE RANGE (FROM SP-FILTERED DATA) ---
  const { minDate, maxDate } = useMemo(() => {
    let min = new Date(8640000000000000);
    let max = new Date(-8640000000000000);
    let hasData = false;

    parsedData.forEach(row => {
      if (row._date) {
        if (row._date < min) min = row._date
        if (row._date > max) max = row._date
        hasData = true
      }
    })
    
    if (!hasData) return { minDate: new Date(), maxDate: new Date() }
    return { minDate: min, maxDate: max }
  }, [parsedData])

  const { allProviders, offices } = useMemo(() => {
    const providersSet = new Set<string>()
    const officesSet = new Set<string>()

    parsedData.forEach(row => {
      const provider = row.CONNAME || "Unknown"
      const office = row._office || "Unknown"
      providersSet.add(provider)
      officesSet.add(office)
    })
    
    return { 
      allProviders: Array.from(providersSet).sort(),
      offices: Array.from(officesSet).sort()
    }
  }, [parsedData])

  // --- 3. APPLY SEARCH FILTER ONLY (SP ALREADY FILTERED BY MODE/CLIENT/OFFICE/DATE) ---
  const chartData = useMemo<ShipmentRecord[]>(() => {
    if (!searchQuery) return parsedData
    
    return parsedData.filter(row => {
      const q = searchQuery.toLowerCase()
      const match = 
        (row.JOBNO?.toString().toLowerCase().includes(q)) ||
        (row.LINER_NAME?.toString().toLowerCase().includes(q)) ||
        (row.CONNAME?.toString().toLowerCase().includes(q)) ||
        (row.POL?.toString().toLowerCase().includes(q)) ||
        (row.POD?.toString().toLowerCase().includes(q)) ||
        (row.ORDERNO?.toString().toLowerCase().includes(q)) ||
        (row.CONTMAWB?.toString().toLowerCase().includes(q)) ||
        (row.CONNO?.toString().toLowerCase().includes(q)) ||
        (row.BLNO?.toString().toLowerCase().includes(q)) ||
        (row.BOOKNO?.toString().toLowerCase().includes(q))
      return match
    })
  }, [parsedData, searchQuery])

  // --- 4. CHART DATA GENERATORS ---
  const getTrend = (key: string, accessor: (r: any) => number) => {
    const map: Record<string, number> = {}
    chartData.forEach(r => {
      if (!r._date) return
      const k = format(r._date, 'MMM yyyy')
      map[k] = (map[k] || 0) + accessor(r)
    })
    return Object.entries(map).map(([name, value]) => ({ name, value }))
  }

  // --- 4. STATS ---
  const kpis = useMemo(() => {
    const uniqueJobs = new globalThis.Map<string, ShipmentRecord>()
    chartData.forEach((r, idx) => {
      const key = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (!uniqueJobs.has(key)) uniqueJobs.set(key, r)
    })
    const uniqueRows = Array.from(uniqueJobs.values()) as ShipmentRecord[]

    const transitStats = calculateTransitStats(uniqueRows)
    const linerStats = calculateLinerStats(chartData)

    // ALL FILTERING IS DONE SERVER-SIDE NOW - Always use backend values from SP
    // Weight is in KG from SP, convert to tons
    const totalWeight = (kpiTotals.CONT_GRWT || 0) / 1000
    const totalShipments = kpiTotals.TOTAL_SHIPMENT || 0
    const displayTransit = avgTransit.AvgTT_Pickup_Arrival || 0
    const displayOnTime = onTime.OnTime_Percentage || 0
    
    // These are not in the main SP output, calculate from data
    const displayMedian = transitStats.median
    const displayFastest = extremes.Fastest_TT || transitStats.min || 0
    const displaySlowest = extremes.Slowest_TT || transitStats.max || 0
    
    // Calculate TEU and CBM from monthlyStats (backend aggregated)
    let backendTEU = 0
    let backendCBM = 0
    if (monthlyStats && monthlyStats.length > 0) {
      backendTEU = monthlyStats.reduce((sum: number, row: any) => sum + cleanNum(row.Total_TEU || row.TOTAL_TEU || 0), 0)
      backendCBM = monthlyStats.reduce((sum: number, row: any) => sum + cleanNum(row.Total_CBM || row.TOTAL_CBM || 0), 0)
    }
    
    // Fallback: calculate from data if not in monthlyStats
    const totalTEU = backendTEU > 0 ? backendTEU : uniqueRows.reduce((sum: number, r: ShipmentRecord) => sum + cleanNum(r.CONT_TEU), 0)
    const totalCBM = backendCBM > 0 ? backendCBM : uniqueRows.reduce((sum: number, r: ShipmentRecord) => sum + cleanNum(r.CONT_CBM), 0)

    return {
      shipments: totalShipments,
      weight: totalWeight, // In tons
      teu: totalTEU,
      cbm: totalCBM,
      chargeableWeight: kpiTotals ? (kpiTotals.ORD_CHBLWT || 0) / 1000 : 0, // In tons
      
      // Transit KPIs (from SP)
      avgTransit: displayTransit,
      minTransit: displayFastest,
      maxTransit: displaySlowest,
      medianTransit: displayMedian,
      stddevTransit: transitStats.stddev,
      transitShipmentCount: transitStats.transitShipmentCount,
      
      // On-Time KPIs (from SP)
      onTimeShipments: transitStats.onTimeShipments,
      onTimeBase: transitStats.onTimeBase,
      onTimePct: displayOnTime,
      
      // Transit Legs (from SP)
      // Backend provides: Avg_Pickup_Arrival, Avg_Departure_Delivery, Avg_ATD_ATA, Avg_Cargo_ATD, Avg_ATA_Delivery
      legs: transitBreakdown ? {
        pickupToArrival: cleanNum(transitBreakdown.Avg_Pickup_Arrival) || 0,
        depToArrival: cleanNum(transitBreakdown.Avg_ATD_ATA) || 0,
        depToDelivery: cleanNum(transitBreakdown.Avg_Departure_Delivery) || 0,
        pickupToDelivery: cleanNum(transitBreakdown.Avg_Pickup_Delivery) || transitStats.legs.pickupToDelivery || 0,
        cargoToATD: cleanNum(transitBreakdown.Avg_Cargo_ATD) || 0,
        ataToDelivery: cleanNum(transitBreakdown.Avg_ATA_Delivery) || 0
      } : {
        ...transitStats.legs,
        cargoToATD: 0,
        ataToDelivery: 0
      },
      
      // Change KPIs (MoM/YoY for all legs)
      changes: transitStats.changes,
      
      // Liner KPIs
      liner: linerStats,
      
      revenue: uniqueRows.reduce((sum: number, r: ShipmentRecord) => sum + (r._financials?.revenue || 0), 0),
      profit: uniqueRows.reduce((sum: number, r: ShipmentRecord) => sum + (r._financials?.profit || 0), 0),
      co2: co2Summary.reduce((sum: number, r: any) => sum + (r.Total_CO2_Tonnes || 0), 0)
    }
  }, [chartData, kpiTotals, monthlyStats, avgTransit, extremes, onTime, transitBreakdown, allProviders])

  const metricConfig = {
    weight: { label: "Weight (Tons)", accessor: (row: any) => cleanNum(row.CONT_GRWT) / 1000 }, // Convert KG to tons
    teu: { label: "TEU", accessor: (row: any) => cleanNum(row.CONT_TEU) || 0 }, // Use direct TEU from database
    cbm: { label: "CBM", accessor: (row: any) => cleanNum(row.CONT_CBM) },
    shipments: { label: "Shipments", accessor: () => 1 }
  } as const

  // Calculate date range for filling missing months
  const dataDateRange = useMemo(() => {
    if (chartData.length === 0) return { min: null, max: null }
    const dates = chartData.map(r => r._date).filter(Boolean) as Date[]
    if (dates.length === 0) return { min: null, max: null }
    return {
      min: new Date(Math.min(...dates.map(d => d.getTime()))),
      max: new Date(Math.max(...dates.map(d => d.getTime())))
    }
  }, [chartData])

  const monthlyTrend = useMemo(() => {
    // Use backend monthlyStats directly
    if (monthlyStats && monthlyStats.length > 0) {
      const monthMap: Record<string, number> = {}
      
      monthlyStats.forEach((row: any) => {
        const month = String(row.MONTH || row.Month || '')
        if (!month) return
        
        // Convert YYYYMM format to YYYY-MM format
        let monthKey = month
        if (month.length === 6 && /^\d{6}$/.test(month)) {
          monthKey = `${month.substring(0, 4)}-${month.substring(4, 6)}`
        }
        
        // Map based on selected trend metric
        let value = 0
        if (trendMetric === 'teu') {
          value = cleanNum(row.TOTAL_TEU || row.Total_TEU || 0)
        } else if (trendMetric === 'cbm') {
          value = cleanNum(row.TOTAL_CBM || row.Total_CBM || 0)
        } else if (trendMetric === 'weight') {
          // Convert weight from KG to tons (consistent with KPI display)
          value = cleanNum(row.TOTAL_WEIGHT_KG || row.Total_Weight_KG || 0) / 1000
        } else if (trendMetric === 'shipments') {
          value = cleanNum(row.TOTAL_SHIPMENT || row.Total_Shipment || 0)
        }
        
        monthMap[monthKey] = value
      })
      
      // Fill missing months with zeros
      const result: Array<{ date: string; val: number }> = []
      if (dataDateRange.min && dataDateRange.max) {
        const start = new Date(dataDateRange.min.getFullYear(), dataDateRange.min.getMonth(), 1)
        const end = new Date(dataDateRange.max.getFullYear(), dataDateRange.max.getMonth(), 1)
        const current = new Date(start)
        
        while (current <= end) {
          const monthKey = format(current, 'yyyy-MM')
          result.push({
            date: monthKey,
            val: Math.round((monthMap[monthKey] || 0) * 100) / 100
          })
          current.setMonth(current.getMonth() + 1)
        }
      } else {
        // Fallback: just use what we have
        return Object.entries(monthMap)
          .map(([date, val]) => ({ date, val: Math.round(val * 100) / 100 }))
          .sort((a, b) => a.date.localeCompare(b.date))
      }
      
      return result
    }
    
    // Fallback to calculating from individual rows if monthly data not available
    const stats: Record<string, number> = {}
    const seenJobs = new Set<string>()
    chartData.forEach((row, idx) => {
      const jobKey = row.JOBNO ? String(row.JOBNO) : `__${idx}`
      if (seenJobs.has(jobKey)) return
      seenJobs.add(jobKey)
      if (!row._date) return
      const monthKey = format(row._date, 'yyyy-MM')
      stats[monthKey] = (stats[monthKey] || 0) + metricConfig[trendMetric].accessor(row)
    })
    
    // Fill missing months
    const result: Array<{ date: string; val: number }> = []
    if (dataDateRange.min && dataDateRange.max) {
      const start = new Date(dataDateRange.min.getFullYear(), dataDateRange.min.getMonth(), 1)
      const end = new Date(dataDateRange.max.getFullYear(), dataDateRange.max.getMonth(), 1)
      const current = new Date(start)
      
      while (current <= end) {
        const monthKey = format(current, 'yyyy-MM')
        result.push({
          date: monthKey,
          val: Math.round((stats[monthKey] || 0) * 100) / 100
        })
        current.setMonth(current.getMonth() + 1)
      }
    } else {
      // Fallback: just use what we have
      return Object.entries(stats)
        .map(([date, val]) => ({ date, val: Math.round(val * 100) / 100 }))
        .sort((a, b) => a.date.localeCompare(b.date))
    }
    
    return result
  }, [monthlyStats, chartData, trendMetric, dataDateRange])

  const monthlyTrendWithPrev = useMemo(() => {
    return monthlyTrend.map((entry, idx) => ({
      ...entry,
      prev: idx > 0 ? monthlyTrend[idx - 1].val : null
    }))
  }, [monthlyTrend])

  const modeStats = useMemo(() => {
    const stats: Record<string, number> = {}
    const seenJobs = new Set<string>()
    chartData.forEach((row, idx) => {
      const jobKey = row.JOBNO ? String(row.JOBNO) : `__${idx}`
      if (seenJobs.has(jobKey)) return
      seenJobs.add(jobKey)
      const m = row._mode || "Unknown" // Use computed mode
      stats[m] = (stats[m] || 0) + 1
    })
    return Object.entries(stats).map(([name, value]) => ({ name, value }))
  }, [chartData])
  const totalModes = useMemo(() => modeStats.reduce((sum, m) => sum + m.value, 0), [modeStats])

  const clientMix = useMemo(() => {
    const map: Record<string, { SEA: number, AIR: number, 'SEA-AIR': number }> = {}
    const seenJobs = new Set<string>()

    chartData.forEach((r, idx) => {
      const jobKey = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (seenJobs.has(jobKey)) return
      seenJobs.add(jobKey)

      const client = r.CONNAME || "Unknown"
      if (!map[client]) map[client] = { SEA: 0, AIR: 0, 'SEA-AIR': 0 }
      if (r._mode === 'SEA' || r._mode === 'AIR' || r._mode === 'SEA-AIR') {
        map[client][r._mode] += 1
      }
    })

    return Object.entries(map)
      .map(([name, counts]) => ({ name, ...counts, total: counts.SEA + counts.AIR + counts['SEA-AIR'] }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8)
  }, [chartData])

  const carrierStats = useMemo(() => {
    const stats: Record<string, number> = {}
    chartData.forEach(row => {
      const c = row._carrier || "Unknown" // Now uses the smart value
      stats[c] = (stats[c] || 0) + 1
    })
    return Object.entries(stats)
      .filter(([name]) => name !== "Unknown")
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 7)
  }, [chartData])
  
  const originStats = useMemo(() => {
    const stats: Record<string, number> = {}
    chartData.forEach(row => {
      const origin = row.POL || "Unknown"
      stats[origin] = (stats[origin] || 0) + cleanNum(row.CONT_GRWT) / 1000
    })
    return Object.entries(stats)
      .map(([name, val]) => ({ name, val: Math.round(val) }))
      .sort((a, b) => b.val - a.val)
      .slice(0, 8)
  }, [chartData])

  const destinationStats = useMemo(() => {
    const stats: Record<string, number> = {}
    chartData.forEach(row => {
      const dest = row.POD || "Unknown"
      stats[dest] = (stats[dest] || 0) + 1
    })
    return Object.entries(stats)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8)
  }, [chartData])

  const clientStats = useMemo(() => {
    const stats: Record<string, { jobs: Set<string>; tons: number }> = {}
    chartData.forEach(row => {
      const client = row.CONNAME || "Unknown"
      if (!stats[client]) stats[client] = { jobs: new Set(), tons: 0 }
      if (row.JOBNO) stats[client].jobs.add(row.JOBNO)
      stats[client].tons += cleanNum(row.CONT_GRWT) / 1000
    })
    return Object.entries(stats)
      .map(([name, info]) => ({ name, shipments: info.jobs.size, tons: Math.round(info.tons * 10) / 10 }))
      .sort((a, b) => b.shipments - a.shipments)
      .slice(0, 6)
  }, [chartData])

  const modeMonthly = useMemo(() => {
    const stats: Record<string, Record<string, number>> = {}
    chartData.forEach(row => {
      if (!row._date) return
      const month = format(row._date, 'yyyy-MM')
      const mode = row._mode || "Unknown"
      if (!stats[month]) stats[month] = {}
      stats[month][mode] = (stats[month][mode] || 0) + 1
    })

    const months = Object.keys(stats).sort((a, b) => a.localeCompare(b))
    const modes = Array.from(new Set(modeStats.map(m => m.name)))

    return months.map(month => {
      const entry: Record<string, any> = { month }
      modes.forEach(mode => {
        entry[mode] = stats[month]?.[mode] || 0
      })
      return entry
    })
  }, [chartData, modeStats])

  const laneStats = useMemo(() => {
    const stats: Record<string, { weight: number; shipments: number }> = {}
    chartData.forEach(row => {
      const origin = row.POL || "Unknown"
      const dest = row.POD || "Unknown"
      const key = `${origin} → ${dest}`
      if (!stats[key]) stats[key] = { weight: 0, shipments: 0 }
      stats[key].weight += cleanNum(row.CONT_GRWT)
      stats[key].shipments += 1
    })
    return Object.entries(stats)
      .map(([name, info]) => {
        // CONT_GRWT is in KG, convert to tons for display
        const weightTons = info.weight / 1000
        return {
          name,
          weight: Math.round(weightTons * 10) / 10,
          shipments: info.shipments
        }
      })
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 8)
  }, [chartData])

  const statusStats = useMemo(() => {
      const stats: Record<string, number> = {}
      chartData.forEach(row => {
          let s = (row.CONT_CONTSTATUS || 'Unknown').toUpperCase()
          // Simplify statuses
          if (s.includes('FCL')) s = 'FCL'
          else if (s.includes('LCL')) s = 'LCL'
          else if (s.includes('MTY')) s = 'Empty'
          else s = 'Other'
          stats[s] = (stats[s] || 0) + 1
      })
      return Object.entries(stats).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [chartData])

  // --- TRANSSHIPMENT (DIRECTVSL: YES = direct vessel, NO = transshipped) ---
  const transshipment = useMemo(() => {
    const jobs = new globalThis.Map<string, any>()
    chartData.forEach((r: any, idx: number) => {
      const flag = String(r.DIRECTVSL || '').trim().toUpperCase()
      if (flag !== 'YES' && flag !== 'NO') return
      const key = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (!jobs.has(key)) jobs.set(key, r)
    })
    const rows = Array.from(jobs.values())
    const transitDays = (r: any) => {
      const a = parseDateValue(r.ATD), b = parseDateValue(r.ATA)
      if (!a || !b) return null
      const d = differenceInDays(b, a)
      return d >= 0 ? d : null
    }
    const summarize = (list: any[]) => {
      const days = list.map(transitDays).filter((d): d is number => d !== null)
      return {
        count: list.length,
        avgDays: days.length ? days.reduce((a, b) => a + b, 0) / days.length : 0,
        tons: list.reduce((a, r) => a + cleanNum(r.CONT_GRWT), 0) / 1000,
        teu: list.reduce((a, r) => a + cleanNum(r.CONT_TEU), 0),
      }
    }
    const direct = rows.filter(r => String(r.DIRECTVSL).trim().toUpperCase() === 'YES')
    const trans = rows.filter(r => String(r.DIRECTVSL).trim().toUpperCase() === 'NO')
    const group = (keyFn: (r: any) => string) => {
      const m: Record<string, { name: string; direct: number; trans: number }> = {}
      rows.forEach(r => {
        const k = keyFn(r) || 'Unknown'
        m[k] = m[k] || { name: k, direct: 0, trans: 0 }
        if (String(r.DIRECTVSL).trim().toUpperCase() === 'NO') m[k].trans++; else m[k].direct++
      })
      return Object.values(m)
        .map(x => ({ ...x, total: x.direct + x.trans, transPct: (x.trans / (x.direct + x.trans)) * 100 }))
        .filter(x => x.trans > 0)
        .sort((a, b) => b.trans - a.trans)
    }
    return {
      total: rows.length,
      direct: summarize(direct),
      trans: summarize(trans),
      transPct: rows.length ? (trans.length / rows.length) * 100 : 0,
      byCarrier: group(r => getCarrier(r)).slice(0, 8),
      byLane: group(r => `${r.POL || '?'} → ${r.POD || '?'}`).slice(0, 10),
      transJobs: trans,
    }
  }, [chartData])

  // --- PERFORMANCE PULSE (extra headline metrics) ---
  const pulse = useMemo(() => {
    const jobs = new globalThis.Map<string, any>()
    chartData.forEach((r: any, idx: number) => {
      const key = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (!jobs.has(key)) jobs.set(key, r)
    })
    const rows = Array.from(jobs.values())
    const n = rows.length || 1
    const clients = new Set(rows.map(r => r.CONCODE || r.CONNAME).filter(Boolean)).size
    const lanes: Record<string, number> = {}
    const carriers: Record<string, number> = {}
    let delivered = 0, lateDep = 0, depBase = 0
    rows.forEach(r => {
      const lane = `${r.POL || '?'} → ${r.POD || '?'}`
      lanes[lane] = (lanes[lane] || 0) + 1
      const c = getCarrier(r)
      carriers[c] = (carriers[c] || 0) + 1
      if (String(r.SHPTSTATUS || '').toUpperCase().includes('DELIVER')) delivered++
      const atd = getValidDate({ ATD: r.ATD }), etd = getValidDate({ ETD: r.ETD })
      if (atd && etd) { depBase++; if (atd > etd) lateDep++ }
    })
    const top = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1])[0] || ['—', 0]
    const [topLane, topLaneN] = top(lanes)
    const [topCarrier, topCarrierN] = top(carriers)
    const tons = kpis.weight || 0
    return {
      clients,
      avgTonsPerShipment: rows.length ? tons / rows.length : 0,
      avgTeuPerShipment: rows.length ? kpis.teu / rows.length : 0,
      deliveredPct: (delivered / n) * 100,
      lateDepPct: depBase ? (lateDep / depBase) * 100 : 0,
      topLane, topLaneShare: (topLaneN / n) * 100,
      topCarrier, topCarrierShare: (topCarrierN / n) * 100,
      co2PerTon: tons > 0 ? ((kpis.co2 || 0) * 1000) / tons : 0,
      uniqueLanes: Object.keys(lanes).length,
    }
  }, [chartData, kpis])

  const recentShipments = useMemo(() => {
    // 1. Sort by Date (Newest first), handle missing dates safely
    const sorted = [...chartData].sort((a, b) => {
      const dateA = a._date ? a._date.getTime() : 0
      const dateB = b._date ? b._date.getTime() : 0
      return dateB - dateA
    })

    // 2. SMART LIMIT:
    // If user is searching, SHOW EVERYTHING (No limit).
    // If user is just browsing, show only Top 12.
    if (searchQuery) {
      return sorted
    }
    
    return sorted.slice(0, 12)
  }, [chartData, searchQuery])

  const mapMarkers = useMemo(() => {
    const markers: Array<{ lat: number; lng: number; label: string; popup: string }> = []
    const seenPorts = new Set<string>()
    
    // Use originStats and destinationStats which have actual port codes
    originStats.forEach(stat => {
      const port = stat.name
      if (port === "Unknown" || !port) return
      const coords = getPortCoords(port)
      if (coords && !seenPorts.has(port)) {
        markers.push({
          lat: coords[0],
          lng: coords[1],
          label: port,
          popup: `Origin: ${stat.val} tons`
        })
        seenPorts.add(port)
      }
    })
    
    destinationStats.forEach(stat => {
      const port = stat.name
      if (port === "Unknown" || !port) return
      const coords = getPortCoords(port)
      if (coords && !seenPorts.has(port)) {
        markers.push({
          lat: coords[0],
          lng: coords[1],
          label: port,
          popup: `Destination: ${stat.value} shipments`
        })
        seenPorts.add(port)
      }
    })
    
    // Fallback: if no markers found, try to get ports directly from chartData
    if (markers.length === 0) {
      const portCounts: Record<string, { pol: number; pod: number }> = {}
      chartData.forEach(row => {
        const pol = row.POL?.toString().trim().toUpperCase()
        const pod = row.POD?.toString().trim().toUpperCase()
        if (pol && pol !== "UNKNOWN") {
          if (!portCounts[pol]) portCounts[pol] = { pol: 0, pod: 0 }
          portCounts[pol].pol++
        }
        if (pod && pod !== "UNKNOWN") {
          if (!portCounts[pod]) portCounts[pod] = { pol: 0, pod: 0 }
          portCounts[pod].pod++
        }
      })
      
      Object.entries(portCounts)
        .sort((a, b) => (b[1].pol + b[1].pod) - (a[1].pol + a[1].pod))
        .slice(0, 20)
        .forEach(([port, counts]) => {
          const coords = getPortCoords(port)
          if (coords && !seenPorts.has(port)) {
            markers.push({
              lat: coords[0],
              lng: coords[1],
              label: port,
              popup: `POL: ${counts.pol}, POD: ${counts.pod}`
            })
            seenPorts.add(port)
          }
        })
    }
    
    return markers
  }, [originStats, destinationStats, chartData])

  // Calculate unique routes (POL → POD) for map lines
  const mapRoutes = useMemo(() => {
    const routeMap = new globalThis.Map<string, { pol: string; pod: string; shipments: number }>()
    
    chartData.forEach(row => {
      const pol = row.POL?.toString().trim().toUpperCase()
      const pod = row.POD?.toString().trim().toUpperCase()
      if (!pol || !pod || pol === "UNKNOWN" || pod === "UNKNOWN" || pol === pod) return
      
      const routeKey = `${pol}→${pod}`
      if (!routeMap.has(routeKey)) {
        routeMap.set(routeKey, { pol, pod, shipments: 0 })
      }
      routeMap.get(routeKey)!.shipments++
    })
    
    const routes: Array<{ from: [number, number]; to: [number, number]; label: string; shipments: number }> = []
    
    routeMap.forEach((route, key) => {
      const polCoords = getPortCoords(route.pol)
      const podCoords = getPortCoords(route.pod)
      
      if (polCoords && podCoords) {
        routes.push({
          from: polCoords,
          to: podCoords,
          label: `${route.pol} → ${route.pod}`,
          shipments: route.shipments
        })
      }
    })
    
    // Sort by shipment count and limit to top routes to avoid clutter
    return routes
      .sort((a, b) => b.shipments - a.shipments)
      .slice(0, 15) // Limit to top 15 routes
  }, [chartData])

  const COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#9333ea']

  const handleRowClick = (record: any) => {
    setSelectedRecord(record)
    setDrawerOpen(true)
  }

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', handleEsc)
    return () => window.removeEventListener('keydown', handleEsc)
  }, [drawerOpen])

  // --- UI HELPERS ---
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(val)
  }

  const formatNumber = (val: number) => {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(val)
  }

  const formatCompactNumber = (val: number) => {
    if (val >= 1000000000) {
      return `${(val / 1000000000).toFixed(1)}B`
    }
    if (val >= 1000000) {
      return `${(val / 1000000).toFixed(1)}M`
    }
    if (val >= 1000) {
      return `${(val / 1000).toFixed(1)}K`
    }
    return formatNumber(val)
  }

  const hasData = chartData.length > 0

  // --- QUICK SNAPSHOT CALCULATIONS ---
  const quickSnapshot = useMemo(() => {
    const uniqueJobs = new globalThis.Map<string, ShipmentRecord>()
    chartData.forEach((r, idx) => {
      const key = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (!uniqueJobs.has(key)) uniqueJobs.set(key, r)
    })
    const uniqueRows = Array.from(uniqueJobs.values())

    // On-Time %: Shipments where ATD <= ETD (or ATA <= ETA)
    let onTimeCount = 0
    let totalWithDates = 0
    uniqueRows.forEach((r: ShipmentRecord) => {
      const etd = getValidDate({ ETD: r.ETD })
      const atd = getValidDate({ ATD: r.ATD })
      const eta = getValidDate({ ETA: r.ETA })
      const ata = getValidDate({ ATA: r.ATA })
      
      if (atd && etd) {
        totalWithDates++
        if (atd <= etd) onTimeCount++
      } else if (ata && eta) {
        totalWithDates++
        if (ata <= eta) onTimeCount++
      }
    })
    const onTimePercent = totalWithDates > 0 ? Math.round((onTimeCount / totalWithDates) * 100) : 0

    // Exceptions: Shipments with delays or status issues
    const exceptions = uniqueRows.filter((r: ShipmentRecord) => {
      const atd = getValidDate({ ATD: r.ATD })
      const etd = getValidDate({ ETD: r.ETD })
      if (atd && etd && atd > etd) return true
      const status = (r.SHPTSTATUS || '').toUpperCase()
      return status.includes('DELAY') || status.includes('EXCEPTION') || status.includes('ISSUE')
    }).length

    // Fleet Utilization: Based on container utilization percentage
    let totalUtilization = 0
    let utilizationCount = 0
    uniqueRows.forEach((r: ShipmentRecord) => {
      const util = cleanNum(r.CONT_UTILIZATION || r.CONT_UTILIZEDPER)
      if (util > 0) {
        totalUtilization += util
        utilizationCount++
      }
    })
    const avgUtilization = utilizationCount > 0 ? Math.round(totalUtilization / utilizationCount) : 0

    // Sea Freight Yield: Revenue per TEU for SEA shipments
    let seaRevenue = 0
    let seaTEU = 0
    uniqueRows.forEach((r: ShipmentRecord) => {
      if (r._mode === 'SEA' || r._mode === 'SEA-AIR') {
        seaRevenue += (r._financials?.revenue || 0)
        seaTEU += r._teu || 0
      }
    })
    const seaFreightYield = seaTEU > 0 ? Math.round(seaRevenue / seaTEU) : 0

    return {
      onTime: onTimePercent,
      exceptions: exceptions,
      utilization: avgUtilization,
      yield: seaFreightYield
    }
  }, [chartData])

  // --- INVOICE TOTALS ---
  const invoiceTotals = useMemo(() => {
    const uniqueJobs = new globalThis.Map<string, ShipmentRecord>()
    chartData.forEach((r, idx) => {
      const key = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (!uniqueJobs.has(key)) uniqueJobs.set(key, r)
    })
    const uniqueRows = Array.from(uniqueJobs.values())

    let paid = 0
    let pending = 0
    let unpaid = 0

    uniqueRows.forEach((r: ShipmentRecord) => {
      const revenue = r._financials?.revenue || 0
      const status = (r.SHPTSTATUS || '').toUpperCase()
      const docRecd = getValidDate({ DOCRECD: r.DOCRECD })
      const approval = getValidDate({ APPROVAL: r.APPROVAL })

      // Simple logic: If approved and docs received, consider paid
      // If docs received but not approved, pending
      // Otherwise unpaid
      if (approval && docRecd && revenue > 0) {
        paid += revenue
      } else if (docRecd && revenue > 0) {
        pending += revenue
      } else if (revenue > 0) {
        unpaid += revenue
      }
    })

    return { paid, pending, unpaid }
  }, [chartData])

  // List of unique offices from POL codes
  const officeOptions = ['NH1', 'BOM', 'MAA', 'BLR', 'CCU', 'KH1', 'DEL', 'JNPT', 'CHN', ...offices]
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort()

  // --- DYNAMIC THEMING & TERMINOLOGY BASED ON APPLIED FILTERS ---
  const isAirMode = appliedMode === 'AIR'
  const isSeaMode = appliedMode === 'SEA' || appliedMode === 'SEA-AIR' || appliedMode === null

  // Dynamic text variables
  const termShipment = isAirMode ? "Air Waybill" : "Shipment"
  const termShipments = isAirMode ? "Air Waybills" : "Shipments"
  const termCarrier = isAirMode ? "Airline" : "Liner"
  const termCarriers = isAirMode ? "Airlines" : "Liners"
  const termRouting = isAirMode ? "Flight Routing" : "Shipment Routing"
  const termFiles = isAirMode ? "AWBs" : "files"

  // Dynamic Icon variables
  const IconTransport = isAirMode ? Plane : Ship
  const IconDeparture = isAirMode ? PlaneTakeoff : Ship
  const IconArrival = isAirMode ? PlaneLanding : Anchor
  const themeColor = isAirMode ? "text-sky-500" : "text-blue-600"
  const bgThemeColor = isAirMode ? "bg-sky-100 dark:bg-sky-900/30" : "bg-blue-100 dark:bg-blue-900/30"
  const carrierTerm = isAirMode ? "Airline" : "Liner"
  const routingTerm = isAirMode ? "Flight Routes" : "Top Lanes"
  const shipmentTerm = isAirMode ? "Air Waybills" : "Shipments"

  // AIR-specific metrics
  const airMetrics = useMemo(() => {
    if (!isAirMode) return null
    
    // Use the backend provided airline performance if available
    if (airlinePerformance && airlinePerformance.length > 0) {
      const airlines = airlinePerformance.map((a: any) => ({
        airline: a.Airline_Name || a.AIRLINENAME || 'Unknown Airline',
        airlineCode: a.Airline_Code || a.AIRLINECD || '',
        avgTransit: a.Avg_Transit_Days ? parseFloat(a.Avg_Transit_Days) : 0,
        shipments: a.Total_MAWBs || a.Total_Shipments || 0,
        weight: a.Total_Weight_KG ? parseFloat(a.Total_Weight_KG) : 0,
        cbm: a.Total_CBM ? parseFloat(a.Total_CBM) : 0,
        validTransitCount: a.Avg_Transit_Days ? 1 : 0
      })).filter((a: any) => a.validTransitCount > 0)
         .sort((a: any, b: any) => a.avgTransit - b.avgTransit)

      const totalMawbs = airlinePerformance.reduce((sum: number, a: any) => sum + (a.Total_MAWBs || 0), 0)

      return {
        mawbCount: totalMawbs,
        airlines,
        bestAirline: airlines[0] || null,
        worstAirline: airlines[airlines.length - 1] || null,
        topAirlines: airlines.slice(0, 10), // Take top 10 instead of 5
      }
    }

    // Fallback to client-side calculation if backend data not available
    const uniqueJobs = new globalThis.Map<string, ShipmentRecord>()
    chartData.forEach((r, idx) => {
      const key = r.JOBNO ? String(r.JOBNO) : `__${idx}`
      if (!uniqueJobs.has(key)) uniqueJobs.set(key, r)
    })
    const uniqueRows = Array.from(uniqueJobs.values())
    
    // Count MAWBs (Master Air Waybills)
    const mawbCount = uniqueRows.filter(r => r.CONTMAWB || r.MAWB).length
    
    // Airline performance (similar to liner performance)
    const airlineMap = new globalThis.Map<string, { total: number; count: number; shipments: number }>()
    uniqueRows.forEach((row) => {
      const airline = getCarrier(row)
      const atd = getValidDate(row.ATD)
      const ata = getValidDate(row.ATA)

      if (!airlineMap.has(airline)) {
        airlineMap.set(airline, { total: 0, count: 0, shipments: 0 })
      }

      const stats = airlineMap.get(airline)!
      stats.shipments++

      if (atd && ata && ata >= atd) {
        const days = differenceInDays(ata, atd)
        if (days >= 0 && days < 150) {
          stats.total += days
          stats.count++
        }
      }
    })

    const airlines = Array.from(airlineMap.entries())
      .map(([airline, stats]) => ({
        airline,
        avgTransit: stats.count > 0 ? stats.total / stats.count : 0,
        shipments: stats.shipments,
        validTransitCount: stats.count
      }))
      .filter(a => a.validTransitCount > 0)
      .sort((a, b) => a.avgTransit - b.avgTransit)

    return {
      mawbCount,
      airlines,
      bestAirline: airlines[0] || null,
      worstAirline: airlines[airlines.length - 1] || null,
      topAirlines: airlines.slice(0, 5),
    }
  }, [chartData, isAirMode, airlinePerformance])

  const ctx = {
    kpis, pulse, transshipment, quickSnapshot, monthlyTrend, trendMetric, formatCompactNumber, hasData, isAirMode, isSeaMode, airMetrics, termShipments, termFiles, termRouting, setFullScreenCard, slowestShipments, monthlyTrendWithPrev, setTrendMetric, compareEnabled, setCompareEnabled, metricConfig, formatNumber, recentShipments, searchQuery, handleRowClick, delayDistribution, originStats, laneStats, originModeTEU, linerOnTimePerformance, carrierStats, clientStats, shipmentStatusBreakdown, statusStats, modeStats, modeMonthly, totalModes, containerSizeImpact, weekOfMonthPattern, mapMarkers, mapRoutes, monthlyCO2, co2Summary, hawbStatusFilter, setHawbStatusFilter, chartData,
  }

  return (
    <div className="min-h-screen bg-d-bg font-sans text-d-tx">
      
      {/* TOP NAVBAR */}
      <Navbar />

      {/* FILTERS BAR */}
      <div className="bg-d-bg/95 backdrop-blur border-b border-d-line sticky top-16 z-30">
        <div className="max-w-[1400px] mx-auto px-4 md:px-6 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Mode Filter */}
            <Select 
              value={filters.mode || 'ALL'} 
              onValueChange={handleModeChange}
              disabled={loading}
            >
              <SelectTrigger className="h-9 text-sm w-[130px] border-d-line bg-d-card text-d-tx hover:bg-d-soft">
                <SelectValue placeholder="Mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Modes</SelectItem>
                <SelectItem value="SEA">Sea</SelectItem>
                <SelectItem value="AIR">Air</SelectItem>
                <SelectItem value="SEA-AIR">Sea-Air</SelectItem>
              </SelectContent>
            </Select>

            {/* Office Filter */}
            <Select 
              value={filters.office || 'ALL'} 
              onValueChange={handleOfficeChange}
              disabled={loading}
            >
              <SelectTrigger className="h-9 text-sm w-[130px] border-d-line bg-d-card text-d-tx hover:bg-d-soft">
                <SelectValue placeholder="Office" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Offices</SelectItem>
                {officeOptions.map(office => (
                  <SelectItem key={office} value={office}>{office}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Date Range Filter */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  disabled={loading}
                  className={cn(
                    "h-9 text-sm w-[240px] justify-start text-left font-normal border-d-line bg-d-card text-d-tx hover:bg-d-soft",
                    !dateRange.from && "text-d-mu"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {dateRange.from ? (
                    dateRange.to ? (
                      <>
                        {format(dateRange.from, "MMM dd, yyyy")} - {format(dateRange.to, "MMM dd, yyyy")}
                      </>
                    ) : (
                      format(dateRange.from, "MMM dd, yyyy")
                    )
                  ) : (
                    <span>Date Range</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  initialFocus
                  mode="range"
                  defaultMonth={dateRange.from}
                  selected={{ from: dateRange.from, to: dateRange.to }}
                  onSelect={(range: any) => setDateRange({ from: range?.from, to: range?.to })}
                  numberOfMonths={2}
                />
              </PopoverContent>
            </Popover>

            {/* Client Filter - Only show if there are multiple clients */}
            {clientGroups.length > 1 && (
              <Select 
                value={filters.client || 'ALL'} 
                onValueChange={handleClientChange}
                disabled={loading}
              >
                <SelectTrigger className="h-9 text-sm w-[180px] border-d-line bg-d-card text-d-tx hover:bg-d-soft">
                  <SelectValue placeholder="Client" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Clients</SelectItem>
                  {clientGroups.map(group => (
                    <SelectItem key={group.value} value={group.value}>{group.label || group.value}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {/* Search */}
            <div className="relative flex-1 min-w-[200px] max-w-[300px]">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-d-mu" />
              <Input 
                placeholder="Search shipments..." 
                className="pl-9 h-9 border-d-line bg-d-card text-d-tx hover:bg-d-soft focus:bg-white dark:focus:bg-zinc-950"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                disabled={loading}
              />
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {/* Apply Filters Button */}
              <Button 
                variant="default" 
                size="sm" 
                className="h-9 text-sm bg-d-ink text-d-inkt hover:bg-d-ink/90" 
                onClick={handleApplyFilters}
                disabled={loading}
              >
                Apply Filters
              </Button>

              {/* Reset Button */}
              <Button 
                variant="outline" 
                size="sm" 
                className="h-9 text-sm border-d-line bg-d-card hover:bg-d-rbg text-d-rt hover:text-d-rt" 
                onClick={handleReset}
                disabled={loading}
              >
                <FilterX className="w-4 h-4 mr-2 text-d-rt" /> Reset
              </Button>

              {/* Export Button */}
              <Button 
                variant="outline" 
                size="sm" 
                className="h-9 text-sm border-d-line bg-d-card text-d-tx hover:bg-d-soft" 
                onClick={handleExport}
                disabled={loading}
              >
                <Download className="w-4 h-4 mr-2" /> Export
              </Button>

              {/* Snow Toggle */}
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-full border-d-line bg-d-card text-d-tx hover:bg-d-soft p-0"
                onClick={() => setShowSnow(!showSnow)}
                disabled={loading}
              >
                <Snowflake className="w-4 h-4 text-d-mu" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {showSnow && (
        <Snowfall
          style={{
            position: 'fixed',
            width: '100vw',
            height: '100vh',
            zIndex: 9999,
          }}
          snowflakeCount={200}
        />
      )}

      {/* MAIN DASHBOARD CONTENT */}
      <main className="max-w-[1400px] mx-auto px-4 md:px-6 py-5 flex flex-col gap-4">
        {showWhatsNew && (
          <div className="flex items-center gap-3 rounded-xl border border-d-line bg-d-card px-4 py-2.5 text-sm">
            <span className="shrink-0 rounded-full bg-d-ink px-2 py-0.5 text-[10px] font-bold tracking-wider text-d-inkt">NEW</span>
            <p className="flex-1 min-w-0 truncate text-d-mu">
              <span className="font-medium text-d-tx">Dashboard 2.0</span>
              <span className="hidden sm:inline"> — transshipment insights, richer shipment details and faster navigation.</span>
            </p>
            <button type="button" aria-label="Dismiss" onClick={dismissWhatsNew} className="shrink-0 rounded p-1 text-d-mu hover:bg-d-soft hover:text-d-tx">
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
            </button>
          </div>
        )}

        <HeroOverview {...ctx} />
        <VolumeSection {...ctx} />
        <TransitSection {...ctx} />
        <OriginsSection {...ctx} />
        <CarriersSection {...ctx} />
        <PatternsSection {...ctx} />
        <RoutingSection {...ctx} />
        <AirSection {...ctx} />
      </main>

      {/* Shipment Detail Drawer */}
      <ShipmentDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        record={selectedRecord}
      />

      {/* Full Screen Card Modal */}
      {fullScreenCard && (
        <FullScreenCardModal
          open={!!fullScreenCard}
          onOpenChange={(open) => !open && setFullScreenCard(null)}
          title={getFullScreenTitle(fullScreenCard.type)}
          description={getFullScreenDescription(fullScreenCard.type)}
          cardType={fullScreenCard.type}
          data={fullScreenCard.data}
          chartComponent={renderFullScreenChart(fullScreenCard.type, fullScreenCard.data, ctx)}
          detailsComponent={renderFullScreenDetails(fullScreenCard.type, fullScreenCard.data, ctx)}
        />
      )}

      {/* Footer */}
      <Footer />
    </div>
    
  )
}

// --- SUB-COMPONENTS ---
function KPICard({ title, value, unit, sub, icon }: any) {
  return (
    <Card className="shadow-sm border-l-4 border-l-slate-800">
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-xs font-medium text-slate-500 uppercase">{title}</CardTitle>
        {icon}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-slate-900">{value} <span className="text-sm font-normal text-slate-400">{unit}</span></div>
        {sub && <div className="text-xs text-slate-400 mt-1">{sub}</div>}
      </CardContent>
    </Card>
  )
}

function ChartCard({ title, children }: any) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
      </CardContent>
    </Card>
  )
}

// Helper for Plane Icon
const PlaneIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M2 22h20" />
    <path d="M12 2l-6.5 10 3 2 4.5-4 4.5 4 3-2L12 2z" />
  </svg>
)