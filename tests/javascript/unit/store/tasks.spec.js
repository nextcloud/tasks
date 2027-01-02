import { describe, expect, it, vi } from 'vitest'
import Task from '../../../../src/models/task.js'
import { store } from '../setupStore.js'

/**
 * Adds a recurring task to the store and returns it the way the app gets it, as a reactive proxy.
 *
 * @param {string} uid The uid of the task
 * @param {string} rrule The recurrence rule
 * @return {Task} The task from the store
 */
function addRecurringTask(uid, rrule) {
	const calendar = store.getters.getCalendarById('calendar-1')
	const task = new Task(`BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Nextcloud Tasks
BEGIN:VTODO
UID:${uid}
SUMMARY:${uid}
DUE:20190107T120000
RRULE:${rrule}
END:VTODO
END:VCALENDAR`, calendar)
	const response = { url: `calendar-1/${uid}.ics`, update: () => Promise.resolve(response) }
	task.dav = response
	store.commit('appendTask', task)
	store.commit('addTaskToCalendar', task)
	return store.getters.getTaskByUri(task.uri)
}

describe('store/tasks - complete recurring tasks', () => {
	'use strict'

	// The exception instance is not the subject of these tests.
	vi.spyOn(console, 'error').mockImplementation(() => {})

	it('advances a task which recurs until a date', async () => {
		const task = addRecurringTask('recurring-until', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20190131T120000Z')

		await store.dispatch('handleRecurringTaskCompletion', { task })

		expect(task.dueMoment.format('YYYY-MM-DD HH:mm')).toBe('2019-01-14 12:00')
		expect(task.completed).toBe(false)
		expect(task.dav.data).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20190131T120000Z')
	})

	it('completes a task when its last occurrence is completed', async () => {
		const task = addRecurringTask('recurring-until-over', 'FREQ=WEEKLY;BYDAY=MO;UNTIL=20190110T120000Z')

		await store.dispatch('handleRecurringTaskCompletion', { task })

		expect(task.dueMoment.format('YYYY-MM-DD HH:mm')).toBe('2019-01-07 12:00')
		expect(task.completed).toBe(true)
		expect(task.dav.data).toContain('STATUS:COMPLETED')
	})
})
