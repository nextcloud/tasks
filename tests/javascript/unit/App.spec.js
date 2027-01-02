import { emit } from '@nextcloud/event-bus'
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'vuex'
import App from '../../../src/App.vue'
import calendars from '../../../src/store/calendars.js'
import tasks from '../../../src/store/tasks.js'

// The app never finishes connecting, loading the tasks is not the subject of these tests.
vi.mock('../../../src/services/cdav.js', () => ({ default: { connect: () => new Promise(() => {}) } }))

describe('App.vue - unified search', () => {
	'use strict'

	let store, wrapper, searchField

	beforeEach(() => {
		store = createStore({
			modules: { calendars, tasks },
			actions: { loadCollections: vi.fn(), loadSettings: vi.fn() },
		})
		wrapper = shallowMount(App, {
			global: {
				plugins: [store],
				provide: { $OCA: {} },
				stubs: { RouterView: true },
			},
		})
		searchField = document.createElement('input')
		document.body.append(searchField)

		searchField.focus()
		emit('nextcloud:unified-search.search', { query: 'milk' })
	})

	afterEach(() => {
		wrapper.unmount()
		searchField.remove()
	})

	it('filters the tasks by the search query', () => {
		expect(store.getters.searchQuery).toBe('milk')
	})

	it('keeps the filter when the search is closed', () => {
		searchField.blur()
		emit('nextcloud:unified-search.reset', { query: '' })

		expect(store.getters.searchQuery).toBe('milk')
	})

	it('resets the filter when the search field is emptied', () => {
		emit('nextcloud:unified-search.reset', { query: '' })

		expect(store.getters.searchQuery).toBe('')
	})
})
