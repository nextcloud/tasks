import { shallowMount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TaskBody from '../../../../src/components/TaskBody.vue'
import Task from '../../../../src/models/task.js'
import router from '../../../../src/router.js'
import { store } from '../setupStore.js'

/**
 * Returns the properties for a new subtask, as iCalendar strings
 *
 * @param {string} parentDue The due property of the parent task
 * @param {string} collectionString The collection the parent task is shown in
 * @return {object} The properties
 */
function getSubtaskProperties(parentDue, collectionString = null) {
	const task = new Task(`BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTODO
UID:parent
SUMMARY:Parent
${parentDue}
END:VTODO
END:VCALENDAR`.replace('\n\n', '\n'), store.getters.getCalendarById('calendar-1'))
	const wrapper = shallowMount(TaskBody, {
		props: { task, collectionString },
		global: { plugins: [store, router] },
	})
	const { due, start, allDay } = wrapper.vm.getAdditionalTaskProperties()
	return { due: due?.toString(), start: start?.toString(), allDay }
}

describe('TaskBody.vue - properties of new subtasks', () => {
	'use strict'

	// The current time is 2019-01-01T12:34:56

	it('takes over the due date of the parent task', () => {
		expect(getSubtaskProperties('DUE:20190105T120000Z')).toEqual({ due: '2019-01-05T12:00:00Z', allDay: false })
	})

	it('takes over an all-day due date', () => {
		expect(getSubtaskProperties('DUE;VALUE=DATE:20190105')).toEqual({ due: '2019-01-05', allDay: true })
	})

	it('sets no due date if the parent task has none', () => {
		expect(getSubtaskProperties('')).toEqual({})
	})

	it('prefers the due date required by the collection', () => {
		expect(getSubtaskProperties('DUE:20190105T120000Z', 'today')).toEqual({ due: '2019-01-01T00:00:00' })
	})

	it('does not create subtasks which are due before they start', () => {
		const start = '2019-01-01T12:34:56'
		expect(getSubtaskProperties('DUE:20181231T120000Z', 'current')).toEqual({ start })
		expect(getSubtaskProperties('DUE;VALUE=DATE:20190101', 'current')).toEqual({ start, due: '2019-01-01', allDay: true })
		expect(getSubtaskProperties('DUE:20190105T120000Z', 'current')).toEqual({ start, due: '2019-01-05T12:00:00Z', allDay: false })
	})
})
