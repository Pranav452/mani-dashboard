'use client'

import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Package } from 'lucide-react'

interface ContainerStatusViewProps {
  data: any[]
}

type ShipmentStatus = 'late' | 'ontime' | 'early' | 'in-progress'

interface ContainerGroup {
  containerNo: string
  orders: any[]
  overallStatus: ShipmentStatus
  containerSize: string
  orderCount: number
}

const STATUS_ORDER: ShipmentStatus[] = ['late', 'in-progress', 'ontime', 'early']

const STATUS_LABELS: Record<ShipmentStatus, string> = {
  late: 'Late',
  'in-progress': 'In Progress',
  ontime: 'On Time',
  early: 'Early',
}

export function ContainerStatusView({ data }: ContainerStatusViewProps) {
  const [selectedStatus, setSelectedStatus] = useState<ShipmentStatus | 'all'>('late')
  const [expandedContainer, setExpandedContainer] = useState<string | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 20

  const { containersWithStatus, statusCounts } = useMemo(() => {
    if (!data || data.length === 0) {
      return { containersWithStatus: [] as ContainerGroup[], statusCounts: { late: 0, ontime: 0, early: 0, 'in-progress': 0 } }
    }

    const shipmentsWithStatus = data.map(shipment => {
      const planned = shipment.Transit_Days_Planed
      const actual = shipment.Transit_Days_Actual

      let status: ShipmentStatus

      if (actual == null || Number.isNaN(actual)) {
        status = 'in-progress'
      } else if (actual > planned) {
        status = 'late'
      } else if (actual === planned) {
        status = 'ontime'
      } else {
        status = 'early'
      }

      return { ...shipment, status }
    })

    const containerGroups: Record<string, any[]> = shipmentsWithStatus.reduce((acc, shipment) => {
      const containerNo = shipment.CONTMAWB || shipment.CONNO || 'Unknown'
      if (!acc[containerNo]) {
        acc[containerNo] = []
      }
      acc[containerNo].push(shipment)
      return acc
    }, {} as Record<string, any[]>)

    const counts: Record<ShipmentStatus, number> = {
      late: 0,
      ontime: 0,
      early: 0,
      'in-progress': 0,
    }

    const containers: ContainerGroup[] = Object.entries(containerGroups).map(([containerNo, orders]) => {
      const hasLate = orders.some(o => o.status === 'late')
      const hasInProgress = orders.some(o => o.status === 'in-progress')
      const hasOnTime = orders.some(o => o.status === 'ontime')

      const overallStatus: ShipmentStatus =
        (hasLate && 'late') ||
        (hasInProgress && 'in-progress') ||
        (hasOnTime && 'ontime') ||
        'early'

      counts[overallStatus] += 1

      return {
        containerNo,
        orders,
        overallStatus,
        containerSize: orders[0]?.CONT_CONTSIZE || 'N/A',
        orderCount: orders.length,
      }
    })

    const sorted = containers.sort((a, b) => {
      const statusDiff = STATUS_ORDER.indexOf(a.overallStatus) - STATUS_ORDER.indexOf(b.overallStatus)
      if (statusDiff !== 0) return statusDiff
      return b.orderCount - a.orderCount
    })

    return { containersWithStatus: sorted, statusCounts: counts }
  }, [data])

  const filteredContainers = useMemo(() => {
    const base = selectedStatus === 'all'
      ? containersWithStatus
      : containersWithStatus.filter(c => c.overallStatus === selectedStatus)

    const start = (currentPage - 1) * itemsPerPage
    return base.slice(start, start + itemsPerPage)
  }, [containersWithStatus, selectedStatus, currentPage])

  const totalContainers =
    selectedStatus === 'all'
      ? containersWithStatus.length
      : containersWithStatus.filter(c => c.overallStatus === selectedStatus).length

  const totalPages = Math.max(1, Math.ceil(totalContainers / itemsPerPage))

  const handleStatusChange = (status: ShipmentStatus | 'all') => {
    setSelectedStatus(status)
    setCurrentPage(1)
    setExpandedContainer(null)
  }

  const handlePageChange = (page: number) => {
    const clamped = Math.min(Math.max(page, 1), totalPages)
    setCurrentPage(clamped)
    setExpandedContainer(null)
  }

  const getStatusBadgeClass = (status: ShipmentStatus) => {
    switch (status) {
      case 'late':
        return 'bg-d-rbg text-d-rt'
      case 'ontime':
        return 'bg-d-soft text-d-mu'
      case 'early':
        return 'bg-d-gbg text-d-gt'
      case 'in-progress':
      default:
        return 'bg-d-soft text-d-tx'
    }
  }

  if (!data || data.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <Package className="w-10 h-10 text-d-mu mx-auto mb-3" />
          <p className="text-sm text-d-mu">No container status data available.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      {/* Status filters */}
      <div className="flex items-center justify-between mb-4 pb-3 border-b border-d-line">
        <div className="flex flex-wrap gap-2">
          {(['late', 'ontime', 'early', 'in-progress'] as ShipmentStatus[]).map(status => (
            <Button
              key={status}
              variant={selectedStatus === status ? 'default' : 'outline'}
              size="sm"
              className={cn(
                'text-xs',
                selectedStatus === status ? 'bg-d-ink text-d-mu' : ''
              )}
              onClick={() => handleStatusChange(status)}
            >
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium',
                  getStatusBadgeClass(status)
                )}
              >
                <span>{STATUS_LABELS[status]}</span>
                <span className="tabular-nums">{statusCounts[status]}</span>
              </span>
            </Button>
          ))}
          <Button
            variant={selectedStatus === 'all' ? 'default' : 'outline'}
            size="sm"
            className="text-xs"
            onClick={() => handleStatusChange('all')}
          >
            All
          </Button>
        </div>
        <div className="text-xs text-d-tx">
          Showing {totalContainers} containers
        </div>
      </div>

      {/* Container list */}
      <div className="min-h-0 flex-1 overflow-auto space-y-4">
        {filteredContainers.map(container => {
          const isExpanded = expandedContainer === container.containerNo

          return (
            <Card
              key={container.containerNo}
              className="border border-d-line overflow-hidden"
            >
              <CardHeader
                className="cursor-pointer hover:bg-d-soft transition-colors p-4"
                onClick={() =>
                  setExpandedContainer(prev => (prev === container.containerNo ? null : container.containerNo))
                }
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-d-soft flex items-center justify-center">
                      <Package className="w-5 h-5 text-d-tx" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold text-d-tx">
                        {container.containerNo}
                      </CardTitle>
                      <div className="flex items-center gap-4 mt-1 text-xs text-d-mu">
                        <span>Size: {container.containerSize}</span>
                        <span>
                          {container.orderCount} {container.orderCount === 1 ? 'order' : 'orders'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
                        getStatusBadgeClass(container.overallStatus)
                      )}
                    >
                      <span>{STATUS_LABELS[container.overallStatus]}</span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs"
                    >
                      {isExpanded ? 'Hide orders' : 'View orders'}
                    </Button>
                  </div>
                </div>
              </CardHeader>

              {isExpanded && (
                <CardContent className="p-0 border-t border-d-line">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-d-soft">
                        <tr>
                          <th className="text-left p-3 font-medium text-d-tx">Order No</th>
                          <th className="text-left p-3 font-medium text-d-tx">Consignee</th>
                          <th className="text-left p-3 font-medium text-d-tx">Mode</th>
                          <th className="text-left p-3 font-medium text-d-tx">Origin</th>
                          <th className="text-left p-3 font-medium text-d-tx">Destination</th>
                          <th className="text-left p-3 font-medium text-d-tx">Liner</th>
                          <th className="text-left p-3 font-medium text-d-tx">Container Size</th>
                          <th className="text-right p-3 font-medium text-d-tx">
                            Transit (Planned)
                          </th>
                          <th className="text-right p-3 font-medium text-d-tx">
                            Transit (Actual)
                          </th>
                          <th className="text-left p-3 font-medium text-d-tx">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {container.orders.map((order: any, idx: number) => {
                          const planned = order.Transit_Days_Planed
                          const actual = order.Transit_Days_Actual

                          let status: ShipmentStatus

                          if (actual == null || Number.isNaN(actual)) {
                            status = 'in-progress'
                          } else if (actual > planned) {
                            status = 'late'
                          } else if (actual === planned) {
                            status = 'ontime'
                          } else {
                            status = 'early'
                          }

                          return (
                            <tr
                              key={idx}
                              className={cn(
                                'border-t border-d-line',
                                'hover:bg-d-soft transition-colors'
                              )}
                            >
                              <td className="p-3 text-d-tx font-medium">
                                {order.ORDERNO || 'N/A'}
                              </td>
                              <td className="p-3 text-d-tx">
                                {order.CONNAME || 'N/A'}
                              </td>
                              <td className="p-3">
                                <span
                                  className={cn(
                                    'px-2 py-1 rounded text-xs font-medium',
                                    order.MODE === 'SEA'
                                      ? 'bg-d-soft text-d-tx'
                                      : 'bg-d-soft text-d-tx'
                                  )}
                                >
                                  {order.MODE || 'N/A'}
                                </span>
                              </td>
                              <td className="p-3 text-d-tx">{order.POL || 'N/A'}</td>
                              <td className="p-3 text-d-tx">{order.POD || 'N/A'}</td>
                              <td className="p-3 text-d-tx">
                                {order.LINER_NAME || 'N/A'}
                              </td>
                              <td className="p-3 text-d-tx">
                                {order.CONT_CONTSIZE || 'N/A'}
                              </td>
                              <td className="p-3 text-right tabular-nums">
                                {planned != null ? `${planned} days` : 'N/A'}
                              </td>
                              <td className="p-3 text-right tabular-nums">
                                {actual != null ? `${actual} days` : 'N/A'}
                              </td>
                              <td className="p-3">
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
                                    getStatusBadgeClass(status)
                                  )}
                                >
                                  <span>{STATUS_LABELS[status]}</span>
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              )}
            </Card>
          )
        })}
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-center gap-2 mt-4 pt-4 border-t border-d-line">
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(currentPage - 1)}
          disabled={currentPage <= 1}
        >
          Previous
        </Button>
        <div className="text-xs text-d-tx">
          Page {currentPage} of {totalPages}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => handlePageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

