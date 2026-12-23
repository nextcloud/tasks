/**
 * Nextcloud - Tasks
 *
 * @copyright Copyright (c) 2026 Marcos Nobre <marcos@nobre.pro>
 *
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

import ICAL from 'ical.js'
import moment from '@nextcloud/moment'

import Task from '../models/task.js'
import { getDefaultRecurrenceRuleObject } from '../models/recurrenceRule.js'
import { randomUUID } from './crypto.js'

/**
 * Clone an ICAL.Time without triggering timezone lookups.
 *
 * ical.js may not have all timezones registered, which makes clone() resolve
 * timezone components and fail. This helper copies the local time components
 * instead, so recurrence iteration keeps working with floating times.
 *
 * @param {ICAL.Time} time The time to clone
 * @param {boolean} [isDate] Force the isDate flag of the clone
 * @return {ICAL.Time} A new floating time with the same local components
 */
export function cloneTimeWithoutTimezone(time, isDate = null) {
	let year = time.year
	let month = time.month
	let day = time.day
	let hour = time.hour
	let minute = time.minute
	let second = time.second

	// A UTC time has to be converted to the local components first, because
	// the recurrence iterator works on local time.
	if (time.zone && time.zone.tzid === 'UTC') {
		const jsDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
		year = jsDate.getFullYear()
		month = jsDate.getMonth() + 1
		day = jsDate.getDate()
		hour = jsDate.getHours()
		minute = jsDate.getMinutes()
		second = jsDate.getSeconds()
	}

	return new ICAL.Time({
		year,
		month,
		day,
		hour,
		minute,
		second,
		isDate: isDate !== null ? isDate : time.isDate,
	})
}

/**
 * Build a completed snapshot of a recurring task occurrence.
 *
 * The snapshot is a plain task with a fresh UID. It keeps the properties of
 * the original task, but drops the recurrence machinery, so it can be stored
 * as an independent completed task without conflicting with the master task.
 *
 * @param {Task} task The task to snapshot
 * @param {object} [options] Options for building the snapshot
 * @param {string|null} [options.parentUid] UID of the snapshot parent, if any
 * @param {string|null} [options.siblingUid] UID of the recurring master task
 * @return {Task} The completed occurrence snapshot
 */
export function buildCompletedOccurrenceTask(task, { parentUid = null, siblingUid = null } = {}) {
	const occurrence = new Task(ICAL.stringify(task.jCal), task.calendar)

	occurrence.uid = randomUUID()
	occurrence.created = ICAL.Time.fromJSDate(new Date(), true)
	occurrence.dav = null
	occurrence.conflict = false
	occurrence.subTasks = {}

	// The snapshot represents a single occurrence, not a series.
	occurrence.vtodo.removeAllProperties('rrule')
	occurrence.vtodo.removeAllProperties('recurrence-id')
	occurrence.vtodo.removeAllProperties('exdate')
	occurrence.vtodo.removeAllProperties('rdate')
	occurrence.vtodo.removeAllSubcomponents('valarm')
	occurrence._alarms = []
	occurrence._recurrenceRule = getDefaultRecurrenceRuleObject()
	occurrence._hasMultipleRRules = false
	occurrence._recurrenceId = null

	if (parentUid) {
		occurrence.related = parentUid
	}

	// The root snapshot is linked to its recurring master as a sibling. This
	// keeps the master's subtask list untouched while still marking the
	// snapshot as belonging to this recurrence.
	if (siblingUid) {
		const sibling = occurrence.vtodo.addPropertyWithValue('related-to', siblingUid)
		sibling.setParameter('reltype', 'SIBLING')
	}

	// Open tasks are completed now. Tasks that were already completed keep
	// their original completion date, and cancelled tasks stay cancelled.
	if (task.status !== 'CANCELLED' && !task.completed) {
		occurrence.complete = 100
	}

	return occurrence
}

/**
 * Return the next occurrence of a recurring task.
 *
 * @param {Task} task The recurring task
 * @param {ICAL.Time} instanceDate The current due or start date
 * @return {{nextMoment: moment|null, hasCountLimit: boolean, isLastOccurrence: boolean}} The next occurrence data
 */
export function getNextOccurrence(task, instanceDate) {
	if (!task?.recurrenceRule?.recurrenceRuleValue) {
		return { nextMoment: null, hasCountLimit: false, isLastOccurrence: true }
	}

	const icalRecur = task.recurrenceRule.recurrenceRuleValue.toICALJs()
	const hasCountLimit = icalRecur.count !== null && icalRecur.count > 0

	// A COUNT of one means the current occurrence is the last one.
	if (hasCountLimit && icalRecur.count <= 1) {
		return { nextMoment: null, hasCountLimit, isLastOccurrence: true }
	}

	const startTime = cloneTimeWithoutTimezone(instanceDate)
	const iterator = icalRecur.iterator(startTime)

	let nextOccurrence = iterator.next()

	// The iterator returns occurrences greater than or equal to the start
	// time. When the current date is itself a valid occurrence, the first
	// result is the current one and has to be skipped.
	if (nextOccurrence
		&& nextOccurrence.year === startTime.year
		&& nextOccurrence.month === startTime.month
		&& nextOccurrence.day === startTime.day) {
		nextOccurrence = iterator.next()
	}

	if (!nextOccurrence) {
		return { nextMoment: null, hasCountLimit, isLastOccurrence: true }
	}

	// The iterator reuses the returned ICAL.Time, so the components have to
	// be copied before the object is used again.
	const nextMoment = moment({
		year: nextOccurrence.year,
		month: nextOccurrence.month - 1,
		date: nextOccurrence.day,
		hour: nextOccurrence.hour,
		minute: nextOccurrence.minute,
		second: nextOccurrence.second,
	})

	return { nextMoment, hasCountLimit, isLastOccurrence: false }
}
