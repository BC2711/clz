import { useCallback, useMemo, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, Save } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/inventory/ConfirmationDialog'
import { PageState } from '../../components/ui/PageState'
import type { InventoryItemFields } from '../../context/InventoryContextValue'
import { useInventory } from '../../context/useInventory'
import {
  inventoryCategories,
  inventoryStores,
  inventorySuppliers,
} from '../../data/mockInventory'

const inventoryFormSchema = z.object({
  partNumber: z.string().trim().min(1, 'Enter a part number.'),
  description: z.string().trim().min(1, 'Enter an item description.'),
  category: z.string().min(1, 'Select a category.'),
  unit: z.string().trim().min(1, 'Enter a unit of measurement.'),
  store: z.string().min(1, 'Select a store.'),
  binLocation: z.string().trim().min(1, 'Enter a bin location.'),
  minimumLevel: z
    .string()
    .trim()
    .min(1, 'Enter a minimum stock level.')
    .regex(/^\d+$/, 'Use a whole number equal to or above zero.'),
  maximumLevel: z
    .string()
    .trim()
    .min(1, 'Enter a maximum stock level.')
    .regex(/^\d+$/, 'Use a whole number equal to or above zero.'),
  expiryDate: z.string(),
  supplier: z.string(),
})

type InventoryFormValues = z.infer<typeof inventoryFormSchema>

function getErrorMessage(message?: string): string | null {
  return message ? message : null
}

export function InventoryFormPage() {
  const { itemId } = useParams()
  const navigate = useNavigate()
  const { items, createItem, updateItem } = useInventory()
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const item = itemId ? items.find((record) => record.id === itemId) : undefined
  const isEditing = Boolean(itemId)

  const defaultValues = useMemo<InventoryFormValues>(
    () => ({
      partNumber: item?.partNumber ?? '',
      description: item?.description ?? '',
      category: item?.category ?? '',
      unit: item?.unit ?? '',
      store: item?.store ?? '',
      binLocation: item?.binLocation ?? '',
      minimumLevel: item ? String(item.minimumLevel) : '',
      maximumLevel: item ? String(item.maximumLevel) : '',
      expiryDate: item?.expiryDate ?? '',
      supplier: item?.supplier ?? '',
    }),
    [item],
  )

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<InventoryFormValues>({
    resolver: zodResolver(inventoryFormSchema),
    defaultValues,
    mode: 'onSubmit',
  })

  const cancelDiscard = useCallback(() => setConfirmDiscard(false), [])
  const confirmCancel = useCallback(() => navigate('/inventory'), [navigate])

  const onSubmit = (values: InventoryFormValues) => {
    const normalizedPartNumber = values.partNumber.trim().toLocaleUpperCase()
    const duplicate = items.some(
      (record) =>
        record.id !== item?.id &&
        record.partNumber.trim().toLocaleUpperCase() === normalizedPartNumber,
    )

    if (duplicate) {
      setError('partNumber', {
        type: 'validate',
        message: 'This part number is already registered. Part numbers must be unique.',
      })
      return
    }

    const fields: InventoryItemFields = {
      partNumber: values.partNumber.trim(),
      description: values.description.trim(),
      category: values.category,
      unit: values.unit.trim(),
      store: values.store,
      binLocation: values.binLocation.trim(),
      minimumLevel: Number(values.minimumLevel),
      maximumLevel: Number(values.maximumLevel),
      expiryDate: values.expiryDate || undefined,
      supplier: values.supplier || undefined,
    }

    const result = item
      ? updateItem(item.id, fields)
      : createItem(fields)

    if (!result.ok) {
      setError('root', { type: 'permission', message: result.error })
      return
    }

    navigate(`/inventory/${result.item.id}`, {
      state: {
        successMessage: `Demo item ${item ? 'updated' : 'added'} in this tab only. It has not been saved to a CLZ server.`,
      },
    })
  }

  const requestCancel = () => {
    if (isDirty) {
      setConfirmDiscard(true)
    } else {
      navigate('/inventory')
    }
  }

  if (isEditing && !item) {
    return (
      <div className="page inventory-page">
        <PageState
          kind="error"
          title="Inventory item not found"
          description="The item may have been removed from this temporary demo session."
        >
          <Link className="inventory-inline-link" to="/inventory">
            Return to inventory
          </Link>
        </PageState>
      </div>
    )
  }

  return (
    <div className="page inventory-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">INVENTORY</div>
          <h1>{isEditing ? 'Edit inventory item' : 'Add inventory item'}</h1>
          <p>
            {isEditing
              ? 'Update the item details in the demo inventory.'
              : 'Register a new item in the demo inventory.'}
          </p>
        </div>
        <Link className="inventory-back-link" to="/inventory">
          <ArrowLeft size={16} /> Back to inventory
        </Link>
      </div>

      <PageState
        kind="success"
        title="Demo session only"
        description="Submitting this form updates temporary in-memory demo data in this tab. It does not write to a CLZ server or persist after a reload."
      />

      <form className="inventory-form panel" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="inventory-form__heading">
          <div>
            <h2>Item information</h2>
            <p>Fields marked with * are required.</p>
          </div>
          <span className="inventory-form__required-note">* Required</span>
        </div>

        <div className="inventory-form__grid">
          <label className="inventory-field">
            <span>Part number <b>*</b></span>
            <input
              {...register('partNumber')}
              aria-invalid={Boolean(errors.partNumber)}
              aria-describedby={errors.partNumber ? 'part-number-error' : 'part-number-help'}
              autoComplete="off"
              placeholder="e.g. CLZ-FD-001"
            />
            {getErrorMessage(errors.partNumber?.message) ? (
              <span className="inventory-field__error" id="part-number-error" role="alert">
                {errors.partNumber?.message}
              </span>
            ) : (
              <span className="inventory-field__help" id="part-number-help">
                Must be unique across the inventory.
              </span>
            )}
          </label>

          <label className="inventory-field inventory-field--wide">
            <span>Item description <b>*</b></span>
            <input
              {...register('description')}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={errors.description ? 'description-error' : undefined}
              placeholder="Enter a clear item description"
            />
            {errors.description?.message && (
              <span className="inventory-field__error" id="description-error" role="alert">
                {errors.description.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Category <b>*</b></span>
            <select
              {...register('category')}
              aria-invalid={Boolean(errors.category)}
              aria-describedby={errors.category ? 'category-error' : undefined}
            >
              <option value="">Select category</option>
              {inventoryCategories.map((category) => (
                <option value={category} key={category}>{category}</option>
              ))}
            </select>
            {errors.category?.message && (
              <span className="inventory-field__error" id="category-error" role="alert">
                {errors.category.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Unit of measurement <b>*</b></span>
            <input
              {...register('unit')}
              aria-invalid={Boolean(errors.unit)}
              aria-describedby={errors.unit ? 'unit-error' : undefined}
              placeholder="e.g. units, boxes, bags"
            />
            {errors.unit?.message && (
              <span className="inventory-field__error" id="unit-error" role="alert">
                {errors.unit.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Store <b>*</b></span>
            <select
              {...register('store')}
              aria-invalid={Boolean(errors.store)}
              aria-describedby={errors.store ? 'store-error' : undefined}
            >
              <option value="">Select store</option>
              {inventoryStores.map((store) => (
                <option value={store} key={store}>{store}</option>
              ))}
            </select>
            {errors.store?.message && (
              <span className="inventory-field__error" id="store-error" role="alert">
                {errors.store.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Bin location <b>*</b></span>
            <input
              {...register('binLocation')}
              aria-invalid={Boolean(errors.binLocation)}
              aria-describedby={errors.binLocation ? 'bin-location-error' : undefined}
              placeholder="e.g. FE-A-02"
            />
            {errors.binLocation?.message && (
              <span className="inventory-field__error" id="bin-location-error" role="alert">
                {errors.binLocation.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Minimum stock level <b>*</b></span>
            <input
              {...register('minimumLevel')}
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              aria-invalid={Boolean(errors.minimumLevel)}
              aria-describedby={errors.minimumLevel ? 'minimum-level-error' : undefined}
              placeholder="0"
            />
            {errors.minimumLevel?.message && (
              <span className="inventory-field__error" id="minimum-level-error" role="alert">
                {errors.minimumLevel.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Maximum stock level <b>*</b></span>
            <input
              {...register('maximumLevel')}
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              aria-invalid={Boolean(errors.maximumLevel)}
              aria-describedby={errors.maximumLevel ? 'maximum-level-error' : undefined}
              placeholder="0"
            />
            {errors.maximumLevel?.message && (
              <span className="inventory-field__error" id="maximum-level-error" role="alert">
                {errors.maximumLevel.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Expiry date <small>Optional</small></span>
            <input
              {...register('expiryDate')}
              type="date"
              aria-invalid={Boolean(errors.expiryDate)}
              aria-describedby={errors.expiryDate ? 'expiry-date-error' : undefined}
            />
            {errors.expiryDate?.message && (
              <span className="inventory-field__error" id="expiry-date-error" role="alert">
                {errors.expiryDate.message}
              </span>
            )}
          </label>

          <label className="inventory-field">
            <span>Supplier <small>Optional</small></span>
            <select {...register('supplier')}>
              <option value="">Not specified</option>
              {inventorySuppliers.map((supplier) => (
                <option value={supplier} key={supplier}>{supplier}</option>
              ))}
            </select>
          </label>
        </div>

        {errors.root?.message && (
          <div className="workflow-error" role="alert">{errors.root.message}</div>
        )}

        <div className="inventory-form__footer">
          <button
            className="inventory-button inventory-button--secondary"
            type="button"
            onClick={requestCancel}
          >
            Cancel
          </button>
          <button
            className="inventory-button inventory-button--primary"
            type="submit"
            disabled={isSubmitting}
          >
            <Save size={16} />
            {isEditing ? 'Update demo item' : 'Add to demo inventory'}
          </button>
        </div>
      </form>

      {confirmDiscard && (
        <ConfirmationDialog
          title="Discard unsaved changes?"
          description="Your form changes will be lost. Nothing has been saved to the CLZ system."
          confirmLabel="Discard changes"
          onConfirm={confirmCancel}
          onCancel={cancelDiscard}
        />
      )}
    </div>
  )
}
