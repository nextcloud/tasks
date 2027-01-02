/**
 * @license AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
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

import { describe, expect, it } from 'vitest'
import Task from '../../../../src/models/task.js'
import {
	buildCompletedOccurrenceTask,
	getNextOccurrence,
} from '../../../../src/utils/recurrenceOccurrence.js'
import { loadICS } from '../../../assets/loadAsset.js'

describe('utils/recurrenceOccurrence', () => {
	'use strict'

	describe('buildCompletedOccurrenceTask', () => {
		it('builds a completed snapshot with a fresh UID and no recurrence', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-daily'), {})
			const occurrence = buildCompletedOccurrenceTask(task)

			expect(occurrence.uid).not.toBe(task.uid)
			expect(occurrence.isRecurring).toBe(false)
			expect(occurrence.vtodo.getFirstProperty('rrule')).toBe(null)
			expect(occurrence.status).toBe('COMPLETED')
			expect(occurrence.complete).toBe(100)
			expect(occurrence.completed).toBe(true)
			expect(occurrence.completedDate).not.toBe(null)
		})

		it('keeps the original completion date of an already completed task', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-subtasks-completed'), {})
			const occurrence = buildCompletedOccurrenceTask(task)

			expect(occurrence.completed).toBe(true)
			expect(occurrence.completedDateMoment.isSame(task.completedDateMoment)).toBe(true)
		})

		it('links the snapshot to the given parent UID', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-subtasks-open'), {})
			const occurrence = buildCompletedOccurrenceTask(task, { parentUid: 'parent-uid' })

			expect(occurrence.related).toBe('parent-uid')
		})

		it('marks the snapshot as a sibling of the recurring master without making it a subtask', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-daily'), {})
			const occurrence = buildCompletedOccurrenceTask(task, { siblingUid: task.uid })

			expect(occurrence.related).toBe(null)
			const sibling = occurrence.vtodo.getAllProperties('related-to')
				.find((property) => property.getFirstParameter('reltype') === 'SIBLING')
			expect(sibling.getFirstValue()).toBe(task.uid)
		})

		it('drops alarms from the snapshot', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-daily'), {})
			task.addAlarm({
				action: 'DISPLAY',
				description: 'Reminder',
				trigger: { value: task.due },
			})
			expect(task.alarms).toHaveLength(1)

			const occurrence = buildCompletedOccurrenceTask(task)

			expect(occurrence.vtodo.getAllSubcomponents('valarm')).toHaveLength(0)
			expect(occurrence.alarms).toHaveLength(0)
		})
	})

	describe('getNextOccurrence', () => {
		it('returns the next day for a daily recurrence', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-daily'), {})
			const { nextMoment, isLastOccurrence } = getNextOccurrence(task, task.due)

			expect(isLastOccurrence).toBe(false)
			expect(nextMoment.diff(task.dueMoment, 'days')).toBe(1)
		})

		it('returns the next interval for a weekly recurrence', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-weekly'), {})
			const { nextMoment } = getNextOccurrence(task, task.due)

			expect(nextMoment.diff(task.dueMoment, 'days')).toBe(14)
		})

		it('skips the current occurrence when the start date is a valid occurrence', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-weekly-same-day'), {})
			const { nextMoment } = getNextOccurrence(task, task.start)

			expect(nextMoment.diff(task.startMoment, 'days')).toBe(7)
		})

		it('marks a COUNT of one as the last occurrence', () => {
			const task = new Task(loadICS('vcalendars/vcalendar-recurring-last-count'), {})
			const { nextMoment, hasCountLimit, isLastOccurrence } = getNextOccurrence(task, task.due)

			expect(hasCountLimit).toBe(true)
			expect(isLastOccurrence).toBe(true)
			expect(nextMoment).toBe(null)
		})
	})
})
