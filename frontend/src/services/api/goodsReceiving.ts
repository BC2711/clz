import { apiRequest } from './client'
import type { ApiNumber } from './inventory'

export interface GoodsReceivedItemRecord {
  id: string
  line_number: number
  item_id: string
  part_number: string
  description: string
  purchase_order_item_id: string | null
  quantity_ordered: ApiNumber | null
  quantity_received: ApiNumber
  quantity_damaged: ApiNumber
  quantity_accepted: ApiNumber
  quantity_missing: ApiNumber
  bin_location_id: string | null
  remarks: string | null
}

export interface GoodsReceivedNoteRecord {
  id: string
  reference: string
  supplier_id: string
  supplier_name: string
  purchase_order_id: string | null
  purchase_order_number: string | null
  receiving_store_id: string
  received_by_id: string
  received_by_display_name: string
  received_at: string
  delivery_reference: string | null
  status: 'Draft' | 'Posted' | string
  posted_at: string | null
  remarks: string | null
  items: GoodsReceivedItemRecord[]
}

export interface GoodsReceivedItemInput {
  purchase_order_item_id: string
  quantity_received: number
  quantity_damaged: number
  quantity_missing: number
  bin_location_id: string | null
  description?: string
  remarks?: string
}

export interface GoodsReceivedNoteCreate {
  supplier_id: string
  purchase_order_id: string
  receiving_store_id: string
  delivery_reference: string
  received_at: string
  items: GoodsReceivedItemInput[]
  remarks: string | null
}

interface GoodsReceivedNotePage {
  items: GoodsReceivedNoteRecord[]
  offset: number
  limit: number
  total: number
}

export async function getAllGoodsReceivedNotes(
  signal?: AbortSignal,
): Promise<GoodsReceivedNoteRecord[]> {
  const notes: GoodsReceivedNoteRecord[] = []
  const limit = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY

  while (offset < total) {
    const page = await apiRequest<GoodsReceivedNotePage>({
      method: 'GET',
      url: '/goods-received-notes',
      params: { offset, limit },
      signal,
    })
    notes.push(...page.items)
    total = page.total
    if (page.items.length === 0) break
    offset += page.items.length
  }

  return notes
}

export function getGoodsReceivedNote(
  noteId: string,
  signal?: AbortSignal,
): Promise<GoodsReceivedNoteRecord> {
  return apiRequest<GoodsReceivedNoteRecord>({
    method: 'GET',
    url: `/goods-received-notes/${encodeURIComponent(noteId)}`,
    signal,
  })
}

export function createGoodsReceivedNote(
  payload: GoodsReceivedNoteCreate,
): Promise<GoodsReceivedNoteRecord> {
  return apiRequest<GoodsReceivedNoteRecord>({
    method: 'POST',
    url: '/goods-received-notes',
    data: payload,
  })
}

export function confirmGoodsReceivedNote(
  noteId: string,
): Promise<GoodsReceivedNoteRecord> {
  return apiRequest<GoodsReceivedNoteRecord>({
    method: 'POST',
    url: `/goods-received-notes/${encodeURIComponent(noteId)}/confirm`,
  })
}
