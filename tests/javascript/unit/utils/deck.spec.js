import { describe, expect, it } from 'vitest'
import { deckReadOnlyHint } from '../../../../src/utils/deck.js'

describe('utils/deck', () => {
	'use strict'

	it('explains that the tasks of a Deck board are read-only', () => {
		expect(deckReadOnlyHint({ id: 'app-generated--deck--board-1', readOnly: true })).toBe('Tasks from Deck are read-only')
	})

	it('gives no explanation for other lists and for writable boards', () => {
		expect(deckReadOnlyHint({ id: 'personal', readOnly: false })).toBeUndefined()
		expect(deckReadOnlyHint({ id: 'shared-by-alice', readOnly: true })).toBeUndefined()
		expect(deckReadOnlyHint({ id: 'app-generated--deck--board-1', readOnly: false })).toBeUndefined()
	})
})
