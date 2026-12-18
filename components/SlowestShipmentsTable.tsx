'use client'

import { useState, useMemo } from 'react'
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Search, ArrowUpDown, Package } from "lucide-react"
import { cn } from "@/lib/utils"

interface SlowestShipmentsTableProps {
  data: any[]
}

type SortField = 'ORDERNO' | 'CONNAME' | 'MODE' | 'POL' | 'POD' | 'LINER_NAME' | 'Transit_Days_Planed' | 'Transit_Days_Actual'
type SortOrder = 'asc' | 'desc'

export function SlowestShipmentsTable({ data }: SlowestShipmentsTableProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [sortField, setSortField] = useState<SortField>('Transit_Days_Planed')
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc')

  // Filter and sort data
  const processedData = useMemo(() => {
    if (!data || data.length === 0) return []

    // Filter by search query
    let filtered = data
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase()
      filtered = data.filter((row: any) => {
        return (
          (row.ORDERNO && String(row.ORDERNO).toLowerCase().includes(query)) ||
          (row.CONNAME && String(row.CONNAME).toLowerCase().includes(query)) ||
          (row.MODE && String(row.MODE).toLowerCase().includes(query)) ||
          (row.POL && String(row.POL).toLowerCase().includes(query)) ||
          (row.POD && String(row.POD).toLowerCase().includes(query)) ||
          (row.LINER_NAME && String(row.LINER_NAME).toLowerCase().includes(query)) ||
          (row.CONTMAWB && String(row.CONTMAWB).toLowerCase().includes(query)) ||
          (row.CONT_CONTSIZE && String(row.CONT_CONTSIZE).toLowerCase().includes(query))
        )
      })
    }

    // Sort
    const sorted = [...filtered].sort((a, b) => {
      let aVal = a[sortField]
      let bVal = b[sortField]

      // Handle null/undefined values
      if (aVal == null && bVal == null) return 0
      if (aVal == null) return sortOrder === 'asc' ? 1 : -1
      if (bVal == null) return sortOrder === 'asc' ? -1 : 1

      // Convert to strings for comparison if not numbers
      if (typeof aVal === 'string') aVal = aVal.toLowerCase()
      if (typeof bVal === 'string') bVal = bVal.toLowerCase()

      if (aVal < bVal) return sortOrder === 'asc' ? -1 : 1
      if (aVal > bVal) return sortOrder === 'asc' ? 1 : -1
      return 0
    })

    return sorted
  }, [data, searchQuery, sortField, sortOrder])

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('desc')
    }
  }

  const SortButton = ({ field, label }: { field: SortField; label: string }) => (
    <button
      onClick={() => handleSort(field)}
      className="flex items-center gap-1 hover:text-d-tx transition-colors"
    >
      {label}
      <ArrowUpDown className={cn(
        "h-3 w-3",
        sortField === field ? "text-d-tx" : "text-d-mu"
      )} />
    </button>
  )

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <Package className="w-12 h-12 text-d-mu mx-auto mb-3" />
          <p className="text-d-mu">No slowest shipment data available</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      {/* Search Bar */}
      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-d-mu" />
          <Input
            placeholder="Search by order, consignee, mode, origin, destination, liner, container..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        {searchQuery && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSearchQuery('')}
          >
            Clear
          </Button>
        )}
      </div>

      {/* Results Count */}
      <div className="mb-2 text-sm text-d-tx">
        Showing {processedData.length} {processedData.length === 1 ? 'result' : 'results'}
        {searchQuery && ` for "${searchQuery}"`}
      </div>

      {/* Table */}
      <div className="min-h-0 min-w-0 flex-1 overflow-auto border border-d-line rounded-lg">
        <table className="w-full text-sm">
          <thead className="bg-d-soft sticky top-0 z-10">
            <tr>
              <th className="text-left p-3 font-medium text-d-tx">
                <SortButton field="ORDERNO" label="Order No" />
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                <SortButton field="CONNAME" label="Consignee" />
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                <SortButton field="MODE" label="Mode" />
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                <SortButton field="POL" label="Origin" />
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                <SortButton field="POD" label="Destination" />
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                <SortButton field="LINER_NAME" label="Liner" />
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                Container
              </th>
              <th className="text-left p-3 font-medium text-d-tx">
                Size
              </th>
              <th className="text-right p-3 font-medium text-d-tx">
                <SortButton field="Transit_Days_Planed" label="Transit (Planned)" />
              </th>
              <th className="text-right p-3 font-medium text-d-tx">
                <SortButton field="Transit_Days_Actual" label="Transit (Actual)" />
              </th>
            </tr>
          </thead>
          <tbody>
            {processedData.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-8 text-center text-d-mu">
                  No results found for "{searchQuery}"
                </td>
              </tr>
            ) : (
              processedData.map((row: any, idx: number) => (
                <tr 
                  key={idx}
                  className={cn(
                    "border-t border-d-line",
                    "hover:bg-d-soft transition-colors"
                  )}
                >
                  <td className="p-3 text-d-tx font-medium">
                    {row.ORDERNO || 'N/A'}
                  </td>
                  <td className="p-3 text-d-tx">
                    {row.CONNAME || 'N/A'}
                  </td>
                  <td className="p-3">
                    <span className={cn(
                      "px-2 py-1 rounded text-xs font-medium",
                      row.MODE === 'SEA' 
                        ? "bg-d-soft text-d-tx"
                        : "bg-d-soft text-d-tx"
                    )}>
                      {row.MODE || 'N/A'}
                    </span>
                  </td>
                  <td className="p-3 text-d-tx">
                    {row.POL || 'N/A'}
                  </td>
                  <td className="p-3 text-d-tx">
                    {row.POD || 'N/A'}
                  </td>
                  <td className="p-3 text-d-tx">
                    {row.LINER_NAME || 'N/A'}
                  </td>
                  <td className="p-3 text-d-tx font-mono text-xs">
                    {row.CONTMAWB || 'N/A'}
                  </td>
                  <td className="p-3 text-d-tx">
                    {row.CONT_CONTSIZE || 'N/A'}
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    <span className={cn(
                      "font-semibold",
                      row.Transit_Days_Planed > 60 
                        ? "text-d-rt"
                        : row.Transit_Days_Planed > 40
                          ? "text-d-rt"
                          : "text-d-tx"
                    )}>
                      {row.Transit_Days_Planed != null ? `${row.Transit_Days_Planed} days` : 'N/A'}
                    </span>
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    <span className={cn(
                      "font-semibold",
                      row.Transit_Days_Actual > 60 
                        ? "text-d-rt"
                        : row.Transit_Days_Actual > 40
                          ? "text-d-rt"
                          : "text-d-tx"
                    )}>
                      {row.Transit_Days_Actual != null ? `${row.Transit_Days_Actual} days` : 'N/A'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
