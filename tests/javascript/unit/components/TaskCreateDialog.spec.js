import { loadState } from '@nextcloud/initial-state'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'vuex'
import CalendarPickerItem from '../../../../src/components/AppSidebar/CalendarPickerItem.vue'
import TaskCreateDialog from '../../../../src/components/TaskCreateDialog.vue'
import calendars from '../../../../src/store/calendars.js'
import settings from '../../../../src/store/settings.js'

vi.mock('@nextcloud/initial-state', () => ({ loadState: vi.fn((app, key, fallback) => fallback) }))
vi.mock('../../../../src/services/cdav.js', () => ({ default: { connect: vi.fn() } }))

/**
 * Opens the dialog and returns the id of the preselected list
 *
 * @param {string|undefined} defaultCalendarId The default list provided by the server, if any
 * @return {Promise<string>} The id of the selected list
 */
async function getSelectedCalendarId(defaultCalendarId) {
	loadState.mockImplementation((app, key, fallback) => {
		return app === 'tasks' && key === 'defaultCalendarId' ? defaultCalendarId ?? fallback : fallback
	})
	const store = createStore({
		modules: {
			calendars: {
				...calendars,
				state: {
					calendars: [
						{ id: 'personal', supportsTasks: true, readOnly: false, order: 1 },
						{ id: 'work', supportsTasks: true, readOnly: false, order: 2 },
						{ id: 'read-only', supportsTasks: true, readOnly: true, order: 0 },
					],
				},
				actions: { getCalendarsAndTrashBin: vi.fn(), fetchCurrentUserPrincipal: vi.fn() },
			},
			settings,
		},
	})
	const wrapper = shallowMount(TaskCreateDialog, {
		global: {
			plugins: [store],
			stubs: { NcModal: { template: '<div><slot /></div>' } },
		},
	})
	await flushPromises()
	return wrapper.findComponent(CalendarPickerItem).props('calendar').id
}

describe('TaskCreateDialog.vue', () => {
	'use strict'

	it('preselects the default list', async () => {
		expect(await getSelectedCalendarId('work')).toBe('work')
	})

	it('preselects the first writable list if there is no usable default list', async () => {
		expect(await getSelectedCalendarId(undefined)).toBe('personal')
		expect(await getSelectedCalendarId('deleted')).toBe('personal')
		expect(await getSelectedCalendarId('read-only')).toBe('personal')
	})
})
