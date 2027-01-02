/**
 * @license AGPL-3.0-or-later
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <http://www.gnu.org/licenses/>.
 *
 */

import { describe, expect, it, vi } from 'vitest'
import Task from '../../../../src/models/task.js'
import calendarsModule from '../../../../src/store/calendars.js'
import tasksModule from '../../../../src/store/tasks.js'
import { loadICS } from '../../../assets/loadAsset.js'

const { actions, mutations } = tasksModule

function createContext(stubs = {}) {
	const state = { tasks: {}, deletedTasks: {}, deleteInterval: null }
	const calendar = {
		id: 'calendar-1',
		readOnly: false,
		isSharedWithMe: false,
		tasks: {},
		dav: {
			createVObject: vi.fn(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: vi.fn(async () => {}),
			})),
		},
	}
	const context = {
		state,
		rootState: {},
		getters: {},
		commit: vi.fn((type, payload) => {
			const mutation = mutations[type] || calendarsModule.mutations[type]
			if (mutation) {
				mutation(state, payload)
			}
		}),
		dispatch: vi.fn(),
	}
	context.dispatch.mockImplementation(async (type, payload) => {
		const handler = stubs[type]
		if (handler) {
			return handler(payload, context)
		}
		const action = actions[type]
		if (action) {
			return action(context, payload)
		}
		return undefined
	})
	context.getters = {
		getParentTask: (task) => Object.values(calendar.tasks).find((search) => search.uid === task.related) || null,
		getTaskByUid: (uid) => Object.values(calendar.tasks).find((task) => task.uid === uid) || null,
	}
	const register = (task) => {
		task.calendar = calendar
		task.dav = {
			url: `calendar-1/${task.uid}.ics`,
			update: vi.fn(async () => {}),
		}
		state.tasks[task.key] = task
		calendar.tasks[task.uid] = task
		return task
	}
	return { context, calendar, register }
}

function createRecurringTaskWithSubtasks() {
	const parent = new Task(loadICS('vcalendars/vcalendar-recurring-subtasks-parent'), {})
	const openSubtask = new Task(loadICS('vcalendars/vcalendar-recurring-subtasks-open'), {})
	const completedSubtask = new Task(loadICS('vcalendars/vcalendar-recurring-subtasks-completed'), {})
	parent.subTasks = {
		[openSubtask.uid]: openSubtask,
		[completedSubtask.uid]: completedSubtask,
	}
	return { parent, openSubtask, completedSubtask }
}

describe('store/tasks - recurring completion', () => {
	'use strict'

	it('creates a completed snapshot of the occurrence and its subtasks', async () => {
		const { context, calendar, register } = createContext()
		const { parent, openSubtask, completedSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)
		register(completedSubtask)

		const occurrence = await actions.createCompletedOccurrence(context, { task: parent })

		expect(occurrence).not.toBe(null)
		expect(occurrence.uid).not.toBe(parent.uid)
		expect(occurrence.status).toBe('COMPLETED')
		expect(occurrence.complete).toBe(100)
		expect(occurrence.vtodo.getFirstProperty('rrule')).toBe(null)
		expect(calendar.dav.createVObject).toHaveBeenCalledTimes(3)

		const snapshots = Object.values(calendar.tasks).filter((task) => {
			return task !== parent && task !== openSubtask && task !== completedSubtask
		})
		expect(snapshots).toHaveLength(3)

		const openSnapshot = snapshots.find((task) => task.summary === 'Open subtask')
		expect(openSnapshot.status).toBe('COMPLETED')
		expect(openSnapshot.complete).toBe(100)
		expect(openSnapshot.related).toBe(occurrence.uid)

		const completedSnapshot = snapshots.find((task) => task.summary === 'Completed subtask')
		expect(completedSnapshot.completedDateMoment.isSame(completedSubtask.completedDateMoment)).toBe(true)

		// The original subtasks stay open for the next occurrence.
		expect(openSubtask.complete).toBe(0)
		expect(openSubtask.completed).toBe(false)
		expect(parent.complete).toBe(0)
		expect(parent.completed).toBe(false)
	})

	it('does not persist anything when a subtask cannot be snapshotted', async () => {
		const { context, calendar, register } = createContext()
		const { parent, openSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)
		openSubtask.calendar = { ...calendar, readOnly: true }
		const originalDueMoment = parent.dueMoment.clone()

		const handled = await actions.handleRecurringTaskCompletion(context, { task: parent })

		expect(handled).toBe(true)
		expect(calendar.dav.createVObject).not.toHaveBeenCalled()
		expect(parent.dueMoment.isSame(originalDueMoment)).toBe(true)
		expect(parent.complete).toBe(0)
		expect(parent.completed).toBe(false)
	})

	it('removes partially stored snapshots when a later write fails', async () => {
		const { context, calendar, register } = createContext()
		const { parent, openSubtask, completedSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)
		register(completedSubtask)
		const originalDueMoment = parent.dueMoment.clone()
		const originalTaskCount = Object.keys(calendar.tasks).length

		calendar.dav.createVObject
			.mockImplementationOnce(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: vi.fn(async () => {}),
			}))
			.mockImplementationOnce(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: vi.fn(async () => {}),
			}))
			.mockImplementationOnce(async () => {
				throw new Error('Could not create the task')
			})

		const handled = await actions.handleRecurringTaskCompletion(context, { task: parent })

		expect(handled).toBe(true)
		expect(calendar.dav.createVObject).toHaveBeenCalledTimes(3)
		expect(parent.dueMoment.isSame(originalDueMoment)).toBe(true)
		expect(Object.keys(calendar.tasks)).toHaveLength(originalTaskCount)

		const deleteCalls = context.commit.mock.calls.filter(([type]) => type === 'deleteTask')
		expect(deleteCalls).toHaveLength(2)
	})

	it('keeps the remaining snapshots when the rollback fails and refuses to duplicate them', async () => {
		const { context, calendar, register } = createContext()
		const { parent, openSubtask, completedSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)
		register(completedSubtask)
		const originalDueMoment = parent.dueMoment.clone()

		const deleteParent = vi.fn(async () => {})
		const deleteOpen = vi.fn(async () => {
			throw new Error('Could not delete the task')
		})
		calendar.dav.createVObject
			.mockImplementationOnce(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: deleteParent,
			}))
			.mockImplementationOnce(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: deleteOpen,
			}))
			.mockImplementationOnce(async () => {
				throw new Error('Could not create the task')
			})

		const handled = await actions.handleRecurringTaskCompletion(context, { task: parent })

		expect(handled).toBe(true)
		expect(calendar.dav.createVObject).toHaveBeenCalledTimes(3)
		expect(parent.dueMoment.isSame(originalDueMoment)).toBe(true)
		expect(Object.keys(calendar.tasks)).toHaveLength(5)

		await expect(actions.createCompletedOccurrence(context, { task: parent }))
			.rejects.toThrow('A completed occurrence of this task already exists')
		expect(calendar.dav.createVObject).toHaveBeenCalledTimes(3)
	})

	it('can retry after a partial failure without duplicating snapshots', async () => {
		const { context, calendar, register } = createContext()
		const { parent, openSubtask, completedSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)
		register(completedSubtask)
		const originalDueMoment = parent.dueMoment.clone()

		calendar.dav.createVObject
			.mockImplementationOnce(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: vi.fn(async () => {}),
			}))
			.mockImplementationOnce(async (vData) => ({
				data: vData,
				url: 'calendar-1/new-task.ics',
				etag: 'etag-1',
				delete: vi.fn(async () => {}),
			}))
			.mockImplementationOnce(async () => {
				throw new Error('Could not create the task')
			})

		await actions.handleRecurringTaskCompletion(context, { task: parent })
		expect(Object.keys(calendar.tasks)).toHaveLength(3)

		await actions.handleRecurringTaskCompletion(context, { task: parent })

		expect(calendar.dav.createVObject).toHaveBeenCalledTimes(6)
		expect(Object.keys(calendar.tasks)).toHaveLength(6)
		expect(parent.dueMoment.diff(originalDueMoment, 'days')).toBe(1)
	})

	it('persists the occurrence before advancing the master task', async () => {
		const { context, calendar, register } = createContext()
		const task = new Task(loadICS('vcalendars/vcalendar-recurring-daily'), {})
		register(task)
		const originalDueMoment = task.dueMoment.clone()

		const handled = await actions.handleRecurringTaskCompletion(context, { task })

		expect(handled).toBe(true)
		expect(calendar.dav.createVObject).toHaveBeenCalledTimes(1)
		expect(task.dueMoment.diff(originalDueMoment, 'days')).toBe(1)
		expect(task.complete).toBe(0)
		expect(task.completed).toBe(false)
		expect(task.status).toBe(null)

		const occurrence = Object.values(calendar.tasks).find((search) => search.uid !== task.uid)
		expect(occurrence.status).toBe('COMPLETED')
		expect(occurrence.complete).toBe(100)
		expect(occurrence.vtodo.getFirstProperty('rrule')).toBe(null)
	})

	it('does not advance the master task when creating the occurrence fails', async () => {
		const { context, register } = createContext({
			createCompletedOccurrence: async () => {
				throw new Error('Could not create the task')
			},
		})
		const task = new Task(loadICS('vcalendars/vcalendar-recurring-daily'), {})
		register(task)
		const originalDueMoment = task.dueMoment.clone()

		const handled = await actions.handleRecurringTaskCompletion(context, { task })

		expect(handled).toBe(true)
		expect(task.dueMoment.isSame(originalDueMoment)).toBe(true)
		expect(task.complete).toBe(0)
		expect(task.completed).toBe(false)
	})

	it('falls back to the normal completion flow for the last occurrence', async () => {
		const { context, calendar, register } = createContext()
		const task = new Task(loadICS('vcalendars/vcalendar-recurring-last-count'), {})
		register(task)
		const originalDueMoment = task.dueMoment.clone()

		const handled = await actions.handleRecurringTaskCompletion(context, { task })

		expect(handled).toBe(false)
		expect(calendar.dav.createVObject).not.toHaveBeenCalled()
		expect(task.dueMoment.isSame(originalDueMoment)).toBe(true)
	})

	it('falls back to the normal completion flow without a due or start date', async () => {
		const { context, calendar, register } = createContext()
		const task = new Task(loadICS('vcalendars/vcalendar-recurring-no-date'), {})
		register(task)

		const handled = await actions.handleRecurringTaskCompletion(context, { task })

		expect(handled).toBe(false)
		expect(calendar.dav.createVObject).not.toHaveBeenCalled()
	})

	it('keeps the original subtasks open when a recurring task is completed', async () => {
		const { context, register } = createContext({
			handleRecurringTaskCompletion: async () => true,
		})
		const { parent, openSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)

		await actions.setPercentComplete(context, { task: parent, complete: 100 })

		expect(openSubtask.complete).toBe(0)
		expect(openSubtask.completed).toBe(false)
		expect(parent.complete).toBe(0)
		expect(parent.completed).toBe(false)
		expect(context.commit).not.toHaveBeenCalledWith('setComplete', expect.anything())
	})

	it('completes the subtasks when the recurrence handler falls back', async () => {
		const { context, register } = createContext({
			handleRecurringTaskCompletion: async () => false,
		})
		const { parent, openSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)

		await actions.setPercentComplete(context, { task: parent, complete: 100 })

		expect(openSubtask.complete).toBe(100)
		expect(openSubtask.completed).toBe(true)
		expect(parent.complete).toBe(100)
		expect(parent.completed).toBe(true)
	})

	it('routes a completion through the status selector through the recurrence handler', async () => {
		const { context, register } = createContext({
			handleRecurringTaskCompletion: async () => true,
		})
		const { parent, openSubtask } = createRecurringTaskWithSubtasks()
		register(parent)
		register(openSubtask)

		await actions.setStatus(context, { task: parent, status: 'COMPLETED' })

		expect(openSubtask.status).not.toBe('CANCELLED')
		expect(parent.completed).toBe(false)
		expect(context.commit).not.toHaveBeenCalledWith('setStatus', expect.anything())
	})
})
