/**
 * Nextcloud - Tasks
 *
 * @author Raimund Schlüßler
 *
 * @copyright 2018 Raimund Schlüßler <raimund.schluessler@mailbox.org>
 *
 * This library is free software; you can redistribute it and/or
 * modify it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE
 * License as published by the Free Software Foundation; either
 * version 3 of the License, or any later version.
 *
 * This library is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU AFFERO GENERAL PUBLIC LICENSE for more details.
 *
 * You should have received a copy of the GNU Affero General Public
 * License along with this library. If not, see <http://www.gnu.org/licenses/>.
 *
 */
'use strict'

import { Calendar } from './calendars.js'
import { findVTODObyUid } from './cdav-requests.js'
import { isParentInList, momentToICALTime, parseString } from './storeHelper.js'
import { getDefaultRecurrenceRuleObject } from '../models/recurrenceRule.js'
import SyncStatus from '../models/syncStatus.js'
import Task from '../models/task.js'

import { DateTimeValue, RecurValue } from '@nextcloud/calendar-js'
import { showError } from '@nextcloud/dialogs'
import { emit } from '@nextcloud/event-bus'
import { translate as t } from '@nextcloud/l10n'
import moment from '@nextcloud/moment'

import ICAL from 'ical.js'
import { randomUUID } from '../utils/crypto.js'
import logger from '../utils/logger.js'

/**
 * Clone an ICAL.Time without triggering timezone lookups.
 * ical.js may not have all timezones registered, causing errors when
 * clone() tries to resolve timezone components.
 *
 * This function converts to local time first to handle the case where
 * the ICAL.Time is stored in UTC - we need the local hour values, not UTC.
 *
 * @param {ICAL.Time} time The ICAL.Time to clone
 * @param {boolean} [isDate] Override isDate property (optional)
 * @return {ICAL.Time} A new ICAL.Time with the same local values
 */
function cloneTimeWithoutTimezone(time, isDate = null) {
	let year = time.year
	let month = time.month
	let day = time.day
	let hour = time.hour
	let minute = time.minute
	let second = time.second

	// If the time is in UTC, convert to local time without triggering timezone lookups
	// We check for UTC timezone by looking at the zone property
	if (time.zone && time.zone.tzid === 'UTC') {
		// Create a Date from UTC values, then extract local time components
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

const state = {
	tasks: {},
	searchQuery: '',
	filter: {
		tags: [],
	},
	deletedTasks: {},
	deleteInterval: null,
}

const getters = {
	/**
	 * Returns all tasks corresponding to the calendar
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @param {object} rootState The store root state
	 * @return {Array<Task>} The tasks
	 */
	getTasksByCalendarId: (state, getters, rootState) =>
		/**
		 * @param {string} calendarId The Id of the calendar in question
		 * @return {Array<Task>} The tasks
		 */
		(calendarId) => {
			const calendar = getters.getCalendarById(calendarId)
			if (calendar) {
				return Object.values(calendar.tasks)
			}
			return []
		},

	/**
	 * Returns all tasks which are direct children of the current task
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @param {object} rootState The store root state
	 * @return {Array<Task>} The sub-tasks of the current task
	 */
	getTasksByParent: (state, getters, rootState) =>
		/**
		 * @param {object} parent The parent task
		 * @return {Array<Task>} The sub-tasks of the current task
		 */
		(parent) => {
			return getters.getTasksByCalendarId(parent.calendar.id)
				.filter(task => {
					return task.related === parent.uid
				})
		},

	/**
	 * Returns all tasks of all calendars
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @return {Array} All tasks in store
	 */
	getAllTasks: (state, getters) => {
		let tasks = []
		getters.getTaskCalendars.forEach(calendar => {
			tasks = tasks.concat(Object.values(calendar.tasks))
		})
		return tasks
	},

	/**
	 * Returns the task currently opened by route
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @param {object} rootState The store root state
	 * @return {Task} The task
	 */
	getTaskByRoute: (state, getters, rootState) => (route) => {
		// If a calendar is given, only search in that calendar.
		if (route.params.calendarId) {
			const calendar = getters.getCalendarById(route.params.calendarId)
			if (!calendar) {
				return null
			}
			return Object.values(calendar.tasks).find(task => {
				return task.uri === route.params.taskId
			})
		}
		// Else, we have to search all calendars
		return getters.getTaskByUri(route.params.taskId)
	},

	/**
	 * Returns the task by Uri
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @return {Task} The task
	 */
	getTaskByUri: (state, getters) =>
		/**
		 * @param {string} taskUri The Uri of the task in question
		 * @return {Task} The task
		 */
		(taskUri) => {
			// We have to search in all calendars
			let task
			for (const calendar of getters.getTaskCalendars) {
				task = Object.values(calendar.tasks).find(task => {
					return task.uri === taskUri
				})
				if (task) return task
			}
			return null
		},

	/**
	 * Returns the task by Uri
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @return {Task} The task
	 */
	getTaskByUid: (state, getters) =>
		/**
		 * @param {string} taskUid The Uid of the task in question
		 * @return {Task} The task
		 */
		(taskUid) => {
			// We have to search in all calendars
			let task
			for (const calendar of getters.getTaskCalendars) {
				task = Object.values(calendar.tasks).find(task => {
					return task.uid === taskUid
				})
				if (task) return task
			}
			return null
		},

	/**
	 * Returns the root tasks from a given object
	 *
	 * @return {Array<Task>}
	 */
	findRootTasks: () =>
		/**
		 * @param {object} tasks The tasks to search in
		 * @return {Array<Task>}
		 */
		(tasks) => {
			return Object.values(tasks).filter(task => {
				/**
				 * Check if the task has the related field set.
				 * If it has, then check if the parent task is available
				 * (otherwise it might happen, that this task is not shown at all)
				 */
				return !task.related || !isParentInList(task, tasks)
			})
		},

	/**
	 * Returns the closed root tasks from a given object
	 *
	 * @return {Array<Task>}
	 */
	findClosedRootTasks: () =>
		/**
		 * @param {object} tasks The tasks to search in
		 * @return {Array<Task>}
		 */
		(tasks) => {
			return Object.values(tasks).filter(task => {
				/**
				 * Check if the task has the related field set.
				 * If it has, then check if the parent task is available
				 * (otherwise it might happen, that this task is not shown at all)
				 */
				return (!task.related || !isParentInList(task, tasks)) && task.closed
			})
		},

	/**
	 * Returns the not closed root tasks from a given object
	 *
	 * @return {Array<Task>}
	 */
	findOpenRootTasks: () =>
		/**
		 * @param {object} tasks The tasks to search in
		 * @return {Array<Task>}
		 */
		(tasks) => {
			return Object.values(tasks).filter(task => {
				/**
				 * Check if the task has the related field set.
				 * If it has, then check if the parent task is available
				 * (otherwise it might happen, that this task is not shown at all)
				 */
				return (!task.related || !isParentInList(task, tasks)) && !task.closed
			})
		},

	/**
	 * Returns the parent task of a given task
	 *
	 * @return {Task} The parent task
	 */
	getParentTask: () =>
		/**
		 * @param {Task} task The task of which to find the parent
		 * @return {Task} The parent task
		 */
		(task) => {
			const tasks = task.calendar.tasks
			return Object.values(tasks).find(search => search.uid === task.related) || null
		},

	/**
	 * Returns the current search query
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @param {object} rootState The store root state
	 * @return {string} The current search query
	 */
	searchQuery: (state, getters, rootState) => {
		return state.searchQuery
	},

	/**
	 * Returns the current filter
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @param {object} rootState The store root state
	 * @return {string} The current filter
	 */
	filter: (state, getters, rootState) => {
		return state.filter
	},

	/**
	 * Returns all tags of all tasks
	 *
	 * @param {object} state The store data
	 * @param {object} getters The store getters
	 * @return {Array<string>} All tags
	 */
	tags: (state, getters) => {
		const tasks = getters.getAllTasks
		return tasks.reduce((tags, task) => {
			// Add each tag to the tags array if it's not present yet
			task.tags.forEach((tag) => {
				if (!tags.includes(tag)) {
					tags.push(tag)
				}
			})
			return tags
		}, []).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
	},
}

const mutations = {

	/**
	 * Stores tasks into state
	 *
	 * @param {object} state Default state
	 * @param {Array<Task>} tasks Tasks
	 */
	appendTasks(state, tasks = []) {
		state.tasks = tasks.reduce(function(list, task) {
			if (task instanceof Task) {
				list[task.key] = task
			} else {
				console.error('Wrong task object', task)
			}
			return list
		}, state.tasks)
	},

	/**
	 * Stores task into state
	 *
	 * @param {object} state Default state
	 * @param {Task} task The task to append
	 */
	appendTask(state, task) {
		state.tasks[task.key] = task
	},

	/**
	 * Deletes a task from state
	 *
	 * @param {object} state Default state
	 * @param {Task} task The task to delete
	 */
	deleteTask(state, task) {
		if (state.tasks[task.key] && task instanceof Task) {
			delete state.tasks[task.key]
		}
	},

	/**
	 * Deletes a task from the parent
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to delete from the parents subtask list
	 * @param {Task} data.parent The parent task
	 */
	deleteTaskFromParent(state, { task, parent }) {
		if (task instanceof Task) {
			// Remove task from parents subTask list if necessary
			if (task.related && parent) {
				delete parent.subTasks[task.uid]
			}
		}
	},

	/**
	 * Adds a task to parent task as subtask
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to add to the parents subtask list
	 * @param {Task} data.parent The parent task
	 */
	addTaskToParent(state, { task, parent }) {
		if (task.related && parent) {
			parent.subTasks[task.uid] = task
		}
	},

	/**
	 * Toggles the completed state of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {number} data.complete The complete value
	 */
	setComplete(state, { task, complete }) {
		task.complete = complete
	},

	/**
	 * Toggles the starred state of a task
	 *
	 * @param {object} state The store data
	 * @param {Task} task The task
	 */
	toggleStarred(state, task) {
		if (+task.priority < 1 || +task.priority > 4) {
			task.priority = 1
		} else {
			task.priority = 0
		}
	},

	/**
	 * Toggles the pinned state of a task
	 *
	 * @param {object} state The store data
	 * @param {Task} task The task
	 */
	togglePinned(state, task) {
		task.pinned = !task.pinned
	},

	/**
	 * Toggles the visibility of the subtasks
	 *
	 * @param {object} state The store data
	 * @param {Task} task The task
	 */
	toggleSubtasksVisibility(state, task) {
		task.hideSubtasks = !task.hideSubtasks
	},

	/**
	 * Toggles the visibility of the completed subtasks
	 *
	 * @param {object} state The store data
	 * @param {Task} task The task
	 */
	toggleCompletedSubtasksVisibility(state, task) {
		task.hideCompletedSubtasks = !task.hideCompletedSubtasks
	},

	/**
	 * Sets the summary of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.summary The summary
	 */
	setSummary(state, { task, summary }) {
		task.summary = summary
	},

	/**
	 * Sets the note of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.note The note
	 */
	setNote(state, { task, note }) {
		task.note = note
	},

	/**
	 * Sets the tags of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {Array} data.tags The array of tags
	 */
	setTags(state, { task, tags }) {
		task.tags = tags
	},

	/**
	 * Adds a tag to a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.tag The tag to add
	 */
	addTag(state, { task, tag }) {
		task.tags = task.tags.concat([tag])
	},

	/**
	 * Adds an alarm to a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {object} data.alarm The alarm to add
	 */
	addAlarm(state, { task, alarm }) {
		task.addAlarm(alarm)
	},

	/**
	 * Adds an alarm to a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {object} data.alarm The alarm to add
	 * @param {number} data.index The index of the alarm-item to remove
	 */
	updateAlarm(state, { task, alarm, index }) {
		task.updateAlarm(alarm, index)
	},

	/**
	 * Removes an alarm from a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {number[]} data.indexes The indexes of the alarm-items to remove
	 */
	removeAlarm(state, { task, indexes }) {
		task.removeAlarm(indexes)
	},

	/**
	 * Sets the priority of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.priority The priority
	 */
	setPriority(state, { task, priority }) {
		task.priority = priority
	},

	/**
	 * Sets the location of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.location The location
	 */
	setLocation(state, { task, location }) {
		task.location = location
	},

	/**
	 * Sets the url of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.url The url
	 */
	setUrl(state, { task, url }) {
		task.customUrl = url
	},

	/**
	 * Sets the classification of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.classification The classification
	 */
	setClassification(state, { task, classification }) {
		task.class = classification
	},

	/**
	 * Sets the status of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.status The status
	 */
	setStatus(state, { task, status }) {
		task.status = status
	},

	/**
	 * Sets the sort order of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {number} data.order The sort order
	 */
	setSortOrder(state, { task, order }) {
		task.sortOrder = order
	},

	/**
	 * Sets the due date of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {moment} data.due The due date moment
	 * @param {boolean} data.allDay Whether the date is all-day
	 */
	setDue(state, { task, due, allDay }) {
		if (due === null) {
			// If the date is null, just set (remove) it.
			task.due = due
		} else {
			// Check, that the due date is after the start date.
			// If it is not, shift the start date to keep the difference between start and due equal.
			let start = task.startMoment
			if (start.isValid() && due.isBefore(start)) {
				const currentdue = task.dueMoment
				if (currentdue.isValid()) {
					start.subtract(currentdue.diff(due), 'ms')
				} else {
					start = due.clone()
				}
				task.start = momentToICALTime(start, allDay)
			}
			// Set the due date, convert it to ICALTime first.
			task.due = momentToICALTime(due, allDay)
		}
	},

	/**
	 * Sets the start date of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {moment} data.start The start date moment
	 * @param {boolean} data.allDay Whether the date is all-day
	 */
	setStart(state, { task, start, allDay }) {
		if (start === null) {
			// If the date is null, just set (remove) it.
			task.start = start
		} else {
			// Check, that the start date is before the due date.
			// If it is not, shift the due date to keep the difference between start and due equal.
			let due = task.dueMoment
			if (due.isValid() && start.isAfter(due)) {
				const currentstart = task.startMoment
				if (currentstart.isValid()) {
					due.add(start.diff(currentstart), 'ms')
				} else {
					due = start.clone()
				}
				task.due = momentToICALTime(due, allDay)
			}
			// Set the due date, convert it to ICALTime first.
			task.start = momentToICALTime(start, allDay)
		}
	},

	/**
	 * Sets the completed date of a task
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {moment|null} data.completedDate The completed date moment
	 */
	setCompletedDate(state, { task, completedDate }) {
		if (completedDate !== null) {
			// Check that the completed date is in the past.
			const now = moment(ICAL.Time.fromJSDate(new Date(), true), 'YYYYMMDDTHHmmssZ')
			if (completedDate.isAfter(now)) {
				showError(t('tasks', 'Completion date must be in the past.'))
				return
			}
			// Convert completed date to ICALTime first
			completedDate = momentToICALTime(completedDate, false)
		}
		// Set the completed date
		task.completedDate = completedDate
	},

	/**
	 * Toggles if the start and due dates of a task are all day
	 *
	 * @param {object} state The store data
	 * @param {Task} task The task
	 */
	toggleAllDay(state, task) {
		task.allDay = !task.allDay
	},

	/**
	 * Move task to a different calendar
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {Calendar} data.calendar The calendar to move the task to
	 */
	setTaskCalendar(state, { task, calendar }) {
		task.calendar = calendar
	},

	/**
	 * Move task to a different calendar
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {string} data.related The uid of the related task
	 */
	setTaskParent(state, { task, related }) {
		task.related = related
	},

	/**
	 * Update a task etag
	 *
	 * @param {object} state The store object
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to update
	 */
	updateTaskEtag(state, { task }) {
		if (state.tasks[task.key] && task instanceof Task) {
			// replace task object data
			state.tasks[task.key].dav.etag = task.conflict
		} else {
			console.error('Error while replacing the etag of following task ', task)
		}
	},

	/**
	 * Resets the sync status
	 *
	 * @param {object} state The store object
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to update
	 */
	resetStatus(state, { task }) {
		if (state.tasks[task.key] && task instanceof Task) {
			// replace task object data
			state.tasks[task.key].syncStatus = null
		}
	},

	/**
	 * Update a task
	 *
	 * @param {object} state The store data
	 * @param {Task} task The task to update
	 */
	updateTask(state, task) {
		if (state.tasks[task.key] && task instanceof Task) {
			// replace task object data
			state.tasks[task.key].updateTask(task.jCal)

		} else {
			console.error('Error while replacing the following task ', task)
		}
	},

	/**
	 * Sets the search query
	 *
	 * @param {object} state The store data
	 * @param {string} searchQuery The search query
	 */
	setSearchQuery(state, searchQuery) {
		state.searchQuery = searchQuery
	},

	/**
	 * Sets the filter
	 *
	 * @param {object} state The store data
	 * @param {string} filter The filter
	 */
	setFilter(state, filter) {
		state.filter.tags = filter.tags
		state.filter = filter
	},

	addTaskForDeletion(state, { task }) {
		state.deletedTasks[task.key] = task
	},

	clearTaskFromDeletion(state, { task }) {
		if (state.deletedTasks[task.key] && task instanceof Task) {
			delete state.deletedTasks[task.key]
		}
	},

	/**
	 * Sets the delete countdown value
	 *
	 * @param {object} state The store data
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task
	 * @param {number} data.countdown The countdown value
	 */
	setTaskDeleteCountdown(state, { task, countdown }) {
		task.deleteCountdown = countdown
	},
}

const actions = {

	/**
	 * Creates a new task
	 *
	 * @param {object} context The store mutations
	 * @param {object} taskData The data of the new task
	 * @return {Promise}
	 */
	async createTask(context, taskData) {
		if (!taskData.calendar) {
			taskData.calendar = context.getters.getDefaultCalendar
		}

		// Don't try to create tasks in read-only calendars
		if (taskData.calendar.readOnly) {
			return
		}
		const task = new Task('BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Nextcloud Tasks v' + appVersion + '\nEND:VCALENDAR', taskData.calendar)

		const parsed = parseString(taskData.summary)

		task.created = ICAL.Time.fromJSDate(new Date(), true)
		task.summary = parsed.summary
		task.tags = parsed.tags
		task.hidesubtasks = 0
		if (taskData.priority) {
			task.priority = taskData.priority
		}
		if (taskData.complete) {
			task.complete = taskData.complete
		}
		if (taskData.note) {
			task.note = taskData.note
		}
		if (taskData.due) {
			task.due = taskData.due
		}
		if (taskData.start) {
			task.start = taskData.start
		}
		if (taskData.allDay) {
			task.allDay = taskData.allDay
		}
		if (taskData.related) {
			task.related = taskData.related
			// Check that parent task is not completed, uncomplete if necessary.
			if (task.complete !== 100) {
				const parent = context.getters.getParentTask(task)
				if (parent && parent.completed) {
					await context.dispatch('setPercentComplete', { task: parent, complete: 0 })
				}
			}
		}

		const vData = ICAL.stringify(task.jCal)

		if (!task.dav) {
			// Optimistically add the task to the store, so it shows up
			// immediately while the request to the server is still running.
			task.syncStatus = new SyncStatus('sync', t('tasks', 'Synchronizing to the server.'))
			context.commit('appendTask', task)
			context.commit('addTaskToCalendar', task)
			const parent = context.getters.getTaskByUid(task.related)
			context.commit('addTaskToParent', { task, parent })

			try {
				const response = await task.calendar.dav.createVObject(vData)
				// Write the dav object to the task through the reactive proxy
				// of the store, so the components react to it.
				const reactiveTask = context.getters.getTaskByUid(task.uid)
				if (reactiveTask) {
					reactiveTask.dav = response
					reactiveTask.syncStatus = new SyncStatus('success', t('tasks', 'Successfully created the task.'))
					// Send updates which were queued while the task was created.
					if (reactiveTask.updateScheduled) {
						context.dispatch('updateTask', reactiveTask)
					}
				} else {
					// The task was deleted locally while it was created on the server.
					// So delete it on the server as well.
					await response.delete()
				}

				return task
			} catch (error) {
				logger.error('Could not create the task on the server', { error })
				// Roll back the optimistic creation.
				context.commit('deleteTaskFromParent', { task, parent })
				context.commit('deleteTaskFromCalendar', task)
				context.commit('deleteTask', task)
				showError(t('tasks', 'Could not create the task.'))
				throw error
			}
		}
	},

	/**
	 * Duplicates an existing task. Subtasks are duplicated recursively.
	 *
	 * @param {object} context The store context
	 * @param {object} payload Destructuring object
	 * @param {Task} payload.task The task to duplicate
	 * @param {Calendar} [payload.calendar] The calendar to create the duplicate in (defaults to original task calendar)
	 * @param {Task|null} [payload.parent] The parent task to attach the duplicate to (optional)
	 * @return {Promise<Task>} The newly created duplicate task
	 */
	async duplicateTask(context, payload) {
		// Support being called with either the Task directly or a payload object
		// called as: duplicateTask(task) or duplicateTask({ task, calendar, parent })
		const task = payload && payload.task ? payload.task : payload
		const calendar = payload && payload.calendar ? payload.calendar : (task ? task.calendar : null)
		const parent = payload && Object.prototype.hasOwnProperty.call(payload, 'parent') ? payload.parent : null

		// Don't try to duplicate non-existing tasks
		if (!task) {
			return null
		}
		// Don't try to duplicate tasks into read-only calendars
		if (!calendar || calendar.readOnly) {
			return null
		}
		// Don't duplicate tasks with access class not PUBLIC into calendars shared with me
		if (calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return null
		}

		// Create a new Task from the existing task's jCal
		const vData = ICAL.stringify(task.jCal)
		const newTask = new Task(vData, calendar)

		// Assign a new UID and created timestamp
		newTask.uid = randomUUID()
		newTask.created = ICAL.Time.fromJSDate(new Date(), true)
		newTask.dav = null
		newTask.conflict = false

		// If a parent was provided, link to it. Otherwise, if the original task had
		// a related parent and that parent exists in the target calendar, keep relation.
		if (parent) {
			newTask.related = parent.uid
		} else if (task.related) {
			const existingParent = context.getters.getTaskByUid(task.related)
			if (existingParent && existingParent.calendar && existingParent.calendar.id === calendar.id) {
				newTask.related = task.related
			} else {
				newTask.related = null
			}
		}

		// Optimistically add the duplicate to the store, so it shows up
		// immediately while the request to the server is still running.
		newTask.syncStatus = new SyncStatus('sync', t('tasks', 'Synchronizing to the server.'))
		context.commit('appendTask', newTask)
		context.commit('addTaskToCalendar', newTask)
		const parentLocal = context.getters.getTaskByUid(newTask.related)
		context.commit('addTaskToParent', { task: newTask, parent: parentLocal })

		// Create the new vObject on the server
		try {
			const response = await calendar.dav.createVObject(ICAL.stringify(newTask.jCal))
			// Write the dav object to the task through the reactive proxy
			// of the store, so the components react to it.
			const reactiveNewTask = context.getters.getTaskByUid(newTask.uid)
			if (reactiveNewTask) {
				reactiveNewTask.dav = response
				reactiveNewTask.syncStatus = new SyncStatus('success', t('tasks', 'Successfully duplicated the task.'))
				// Send updates which were queued while the task was created.
				if (reactiveNewTask.updateScheduled) {
					context.dispatch('updateTask', reactiveNewTask)
				}
			}
		} catch (error) {
			console.error(error)
			// Roll back the optimistic creation.
			context.commit('deleteTaskFromParent', { task: newTask, parent: parentLocal })
			context.commit('deleteTaskFromCalendar', newTask)
			context.commit('deleteTask', newTask)
			showError(t('tasks', 'Could not duplicate the task.'))
			return null
		}

		// Duplicate subtasks recursively, attaching them to the new parent
		await Promise.all(Object.values(task.subTasks).map(async (subTask) => {
			await context.dispatch('duplicateTask', { task: subTask, calendar, parent: newTask })
		}))

		return newTask
	},

	/**
	 * Deletes a task
	 *
	 * @param {object} context The store mutations
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to delete
	 * @param {boolean} [data.dav] Trigger a dav deletion
	 */
	async deleteTask(context, { task, dav = true }) {
		// Don't try to delete tasks in read-only calendars
		if (task.calendar.readOnly) {
			return
		}
		// Don't delete tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}

		// Clear task from deletion array
		context.dispatch('clearTaskDeletion', task)

		/**
		 * Deletes a task from the store
		 */
		function deleteTaskFromStore() {
			context.commit('deleteTask', task)
			const parent = context.getters.getTaskByUid(task.related)
			context.commit('deleteTaskFromParent', { task, parent })
			context.commit('deleteTaskFromCalendar', task)
			// We emit the id of the deleted task, to close the sidebar in case it's open.
			emit('tasks:task:deleted', { taskId: task.uri })
			// Stop the delete timeout if no tasks are scheduled for deletion anymore
			if (Object.values(context.state.deletedTasks).length < 1) {
				clearInterval(context.state.deleteInterval)
				context.state.deleteInterval = null
			}
		}
		// Delete all subtasks first
		await Promise.all(Object.values(task.subTasks).map(async (subTask) => {
			await context.dispatch('deleteTask', { task: subTask, dav: true })
		}))
		// Only local delete if the task does not exist on the server
		if (task.dav && dav) {
			await task.dav.delete()
				.then(() => {
					deleteTaskFromStore()
				})
				.catch((error) => {
					console.debug(error)
					task.syncStatus = new SyncStatus('error', t('tasks', 'Could not delete the task.'))
				})
		} else {
			deleteTaskFromStore()
		}
	},

	/**
	 * Schedules a task for deletion
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to delete
	 * @return {Promise}
	 */
	async scheduleTaskDeletion(context, task) {
		// Don't try to delete tasks in read-only calendars
		if (task.calendar.readOnly) {
			return
		}
		// Don't delete tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}

		context.commit('addTaskForDeletion', { task })
		context.commit('setTaskDeleteCountdown', { task, countdown: 7 })
		// Start the delete timeout if it is not running
		if (context.state.deleteInterval === null) {
			context.state.deleteInterval = setInterval(async () => {
				Object.values(context.state.deletedTasks).forEach(task => {
					context.commit('setTaskDeleteCountdown', { task, countdown: --task.deleteCountdown })
					if (task.deleteCountdown <= 0) {
						context.dispatch('deleteTask', { task, dav: true })
					}
				})
			}, 1000)
		}
	},

	/**
	 * Cancels a scheduled task deletion
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to not delete
	 * @return {Promise}
	 */
	async clearTaskDeletion(context, task) {
		context.commit('clearTaskFromDeletion', { task })
		context.commit('setTaskDeleteCountdown', { task, countdown: null })
		// Stop the delete timeout if no tasks scheduled for deletion are left
		if (Object.values(context.state.deletedTasks).length === 0) {
			clearInterval(context.state.deleteInterval)
			context.state.deleteInterval = null
		}
	},

	/**
	 * Updates a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 * @return {Promise}
	 */
	async updateTask(context, task) {
		// If the task was not yet created on the server, we cannot update it.
		// Schedule the update instead, it is sent once the task was created.
		if (!task.dav) {
			task.updateScheduled = true
			return
		}
		// If an update is currently running, we schedule another one an return
		if (task.updateRunning) {
			task.updateScheduled = true
			return
		}
		task.updateRunning = true
		task.updateScheduled = false
		// Don't try to update tasks in read-only calendars
		if (task.calendar.readOnly) {
			return
		}
		// Don't edit tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}

		const vCalendar = ICAL.stringify(task.jCal)

		if (!task.conflict) {
			task.dav.data = vCalendar
			task.syncStatus = new SyncStatus('sync', t('tasks', 'Synchronizing to the server.'))
			try {
				await task.dav.update()
				task.syncStatus = new SyncStatus('success', t('tasks', 'Task successfully saved to server.'))
			} catch (error) {
				// Wrong etag, we most likely have a conflict
				if (error && error.status === 412) {
					// Saving the new etag so that the user can manually
					// trigger a fetchCompleteData without any further errors
					task.conflict = error.xhr.getResponseHeader('etag')
					task.syncStatus = new SyncStatus('conflict', t('tasks', 'Could not update the task because it was changed on the server. Please click to refresh it, local changes will be discarded.'))
				} else {
					task.syncStatus = new SyncStatus('error', t('tasks', 'Could not update the task.'))
				}
			}
		} else {
			task.syncStatus = new SyncStatus('conflict', t('tasks', 'Could not update the task because it was changed on the server. Please click to refresh it, local changes will be discarded.'))
		}
		task.updateRunning = false
		// We have to run again if an update was scheduled in the meantime.
		if (task.updateScheduled) {
			await context.dispatch('updateTask', task)
		}
	},

	/**
	 * Retrieves the task with the given uri from the given calendar
	 * and commits the result
	 *
	 * @param {object} context The store mutations
	 * @param {object} data Destructuring object
	 * @param {Calendar} data.calendar The calendar
	 * @param {string} data.taskUri The uri of the requested task
	 * @return {Task}
	 */
	async getTaskByUri(context, { calendar, taskUri }) {
		const response = await calendar.dav.find(taskUri)
		if (response) {
			const task = new Task(response.data, calendar)
			task.dav = response
			if (task.related) {
				let parent = context.getters.getTaskByUid(task.related)
				// If the parent is not found locally, we try to get it from the server.
				if (!parent) {
					parent = await context.dispatch('getTaskByUid', { calendar, taskUid: task.related })
				}
				context.commit('addTaskToParent', { task, parent })
			}

			// In case we already have subtasks of this task in the store, add them as well.
			const subTasksInStore = context.getters.getTasksByParent(task)
			subTasksInStore.forEach(
				subTask => {
					context.commit('addTaskToParent', { task: subTask, parent: task })
				},
			)

			context.commit('appendTasksToCalendar', { calendar, tasks: [task] })
			context.commit('appendTasks', [task])
			return task
		} else {
			return null
		}
	},

	/**
	 * Retrieves the task with the given uid from the given calendar
	 * and commits the result
	 *
	 * @param {object} context The store mutations
	 * @param {object} data Destructuring object
	 * @param {Calendar} data.calendar The calendar
	 * @param {string} data.taskUid The uid of the requested task
	 * @return {Task}
	 */
	async getTaskByUid(context, { calendar, taskUid }) {
		const response = await findVTODObyUid(calendar, taskUid)
		// We expect to only get zero or one task when we query by UID.
		if (response.length) {
			const task = new Task(response[0].data, calendar)
			task.dav = response[0]
			if (task.related) {
				let parent = context.getters.getTaskByUid(task.related)
				// If the parent is not found locally, we try to get it from the server.
				if (!parent) {
					parent = await context.dispatch('getTaskByUid', { calendar, taskUid: task.related })
				}
				context.commit('addTaskToParent', { task, parent })
			}

			// In case we already have subtasks of this task in the store, add them as well.
			const subTasksInStore = context.getters.getTasksByParent(task)
			subTasksInStore.forEach(
				subTask => {
					context.commit('addTaskToParent', { task: subTask, parent: task })
				},
			)

			context.commit('appendTasksToCalendar', { calendar, tasks: [task] })
			context.commit('appendTasks', [task])
			return task
		} else {
			console.debug('no task')
			return null
		}
	},

	/**
	 * Toggles the completed state of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async toggleCompleted(context, task) {
		// Don't try to edit tasks in read-only calendars
		if (task.calendar.readOnly) {
			return
		}
		// Don't edit tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}
		if (task.completed) {
			await context.dispatch('setPercentComplete', { task, complete: 0 })
		} else {
			await context.dispatch('setPercentComplete', { task, complete: 100 })
		}
	},

	/**
	 * Sets the percent complete property of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setPercentComplete(context, { task, complete }) {
		if (complete === task.complete) {
			return
		}
		if (complete < 100) {
			// uncomplete the parent task
			const parent = context.getters.getParentTask(task)
			if (parent && parent.closed) {
				await context.dispatch('setPercentComplete', { task: parent, complete: 0 })
			}
		} else {
			// complete all sub tasks
			await Promise.all(Object.values(task.subTasks).map(async (subTask) => {
				if (!subTask.closed) {
					await context.dispatch('setPercentComplete', { task: subTask, complete: 100 })
				}
			}))

			// Handle recurring tasks
			if (task.isRecurring && task.recurrenceRule.recurrenceRuleValue) {
				// Optimistically show the task as completed, the recurrence
				// exception is created on the server in the background.
				context.commit('setComplete', { task, complete })
				await context.dispatch('handleRecurringTaskCompletion', { task })
				return // The handler will update the task
			}
		}
		context.commit('setComplete', { task, complete })
		context.dispatch('updateTask', task)
	},

	/**
	 * Toggles the visibility of a tasks subtasks
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async toggleSubtasksVisibility(context, task) {
		context.commit('toggleSubtasksVisibility', task)
		context.dispatch('updateTask', task)
	},

	/**
	 * Toggles the visibility of a tasks completed subtasks
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async toggleCompletedSubtasksVisibility(context, task) {
		context.commit('toggleCompletedSubtasksVisibility', task)
		context.dispatch('updateTask', task)
	},

	/**
	 * Toggles the starred state of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async toggleStarred(context, task) {
		// Don't try to edit tasks in read-only calendars
		if (task.calendar.readOnly) {
			return
		}
		// Don't edit tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}
		context.commit('toggleStarred', task)
		context.dispatch('updateTask', task)
	},

	/**
	 * Toggles the pinned state of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async togglePinned(context, task) {
		// Don't try to edit tasks in read-only calendars
		if (task.calendar.readOnly) {
			return
		}
		// Don't edit tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}
		context.commit('togglePinned', task)
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the summary of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setSummary(context, { task, summary }) {
		context.commit('setSummary', { task, summary })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the note of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setNote(context, { task, note }) {
		if (note === task.note) {
			return
		}
		context.commit('setNote', { task, note })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the tags of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setTags(context, { task, tags }) {
		context.commit('setTags', { task, tags })
		context.dispatch('updateTask', task)
	},

	/**
	 * Adds a tag to a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async addTag(context, { task, tag }) {
		context.commit('addTag', { task, tag })
		context.dispatch('updateTask', task)
	},

	/**
	 * Adds an alarm to a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async addAlarm(context, { task, alarm }) {
		context.commit('addAlarm', { task, alarm })
		context.dispatch('updateTask', task)
	},

	/**
	 * Adds an alarm to a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async updateAlarm(context, { task, alarm, index }) {
		context.commit('updateAlarm', { task, alarm, index })
		context.dispatch('updateTask', task)
	},

	/**
	 * Removes an alarm from a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to remove
	 */
	async removeAlarm(context, { task, indexes }) {
		context.commit('removeAlarm', { task, indexes })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the priority of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setPriority(context, { task, priority }) {
		if (priority === task.priority) {
			return
		}
		// check priority to comply with RFC5545 (to be between 0 and 9)
		priority = (+priority < 0) ? 0 : (+priority > 9) ? 9 : Math.round(+priority)
		context.commit('setPriority', { task, priority })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the location of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setLocation(context, { task, location }) {
		if (location === task.location) {
			return
		}
		context.commit('setLocation', { task, location })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the URL of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setUrl(context, { task, url }) {
		if (url === task.customUrl) {
			return
		}
		context.commit('setUrl', { task, url })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the classification of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setClassification(context, { task, classification }) {
		// check classification to comply with RFC5545 values
		classification = (['PUBLIC', 'PRIVATE', 'CONFIDENTIAL'].indexOf(classification) > -1) ? classification : null
		context.commit('setClassification', { task, classification })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the status of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setStatus(context, { task, status }) {
		// check status to comply with RFC5545 values
		status = (['NEEDS-ACTION', 'COMPLETED', 'IN-PROCESS', 'CANCELLED'].indexOf(status) > -1) ? status : null
		if (status !== 'CANCELLED' && !task.completed) {
			// uncancel the parent task
			const parent = context.getters.getParentTask(task)
			if (parent && parent.closed) {
				await context.dispatch('setStatus', { task: parent, status: 'IN-PROCESS' })
			}
		} else {
			// set all open subtasks to cancelled
			await Promise.all(Object.values(task.subTasks).map(async (subTask) => {
				if (!subTask.closed) {
					await context.dispatch('setStatus', { task: subTask, status: 'CANCELLED' })
				}
			}))
		}
		context.commit('setStatus', { task, status })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the sort order of a task
	 *
	 * @param {object} context The store context
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to update
	 * @param {number} data.order The sort order
	 */
	async setSortOrder(context, { task, order }) {
		if (task.sortOrder === order) {
			return
		}
		context.commit('setSortOrder', { task, order })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the due date of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setDue(context, { task, due, allDay }) {
		context.commit('setDue', { task, due, allDay })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the start date of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setStart(context, { task, start, allDay }) {
		context.commit('setStart', { task, start, allDay })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the completed date of a task
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async setCompletedDate(context, { task, completedDate }) {
		context.commit('setCompletedDate', { task, completedDate })
		context.dispatch('updateTask', task)
	},

	/**
	 * Sets the start or due date to the given day
	 *
	 * @param {object} context The store context
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to update
	 * @param {number} data.day The day to set
	 */
	async setDate(context, { task, day }) {
		const start = task.startMoment.startOf('day')
		const due = task.dueMoment.startOf('day')
		day = moment().startOf('day').add(day, 'days')

		let diff
		// Adjust start date
		if (start.isValid()) {
			diff = start.diff(moment().startOf('day'), 'days')
			diff = diff < 0 ? 0 : diff
			if (diff !== day) {
				const newStart = task.startMoment.year(day.year()).month(day.month()).date(day.date())
				context.commit('setStart', { task, start: newStart })
				context.dispatch('updateTask', task)
			}
		// Adjust due date if start is not set but due is
		} else if (due.isValid()) {
			diff = due.diff(moment().startOf('day'), 'days')
			diff = diff < 0 ? 0 : diff
			if (diff !== day) {
				const newDue = task.dueMoment.year(day.year()).month(day.month()).date(day.date())
				context.commit('setDue', { task, due: newDue })
				context.dispatch('updateTask', task)
			}
		// Set the start date to appropriate value (make start the default)
		} else {
			context.commit('setStart', { task, start: day })
			context.dispatch('updateTask', task)
		}
	},

	/**
	 * Toggles if due and start date of a task are all-day
	 *
	 * @param {object} context The store context
	 * @param {Task} task The task to update
	 */
	async toggleAllDay(context, task) {
		// Don't try to toggle tasks from read-only calendars
		if (task.calendar.readOnly) {
			return task
		}
		// Don't edit tasks in shared calendars with access class not PUBLIC
		if (task.calendar.isSharedWithMe && task.class !== 'PUBLIC') {
			return
		}
		context.commit('toggleAllDay', task)
		if (+context.rootState.settings.settings.allDay !== +task.allDay) {
			context.dispatch('setSetting', { type: 'allDay', value: +task.allDay })
		}
		context.dispatch('updateTask', task)
	},

	/**
	 * Fetch the full vObject from the dav server
	 *
	 * @param {object} context The store mutations
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to fetch
	 * @return {Promise}
	 */
	async fetchFullTask(context, { task }) {
		if (task.conflict !== '') {
			await context.commit('updateTaskEtag', { task })
		}
		return task.dav.fetchCompleteData()
			.then((response) => {
				const newTask = new Task(task.dav.data, task.calendar)
				task.syncStatus = new SyncStatus('success', t('tasks', 'Successfully updated the task.'))
				task.conflict = false
				context.commit('updateTask', newTask)
			})
			.catch((error) => { throw error })
	},

	/**
	 * Moves a task to a new parent task
	 *
	 * @param {object} context The store mutations
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to move
	 * @param {Task} data.parent The new parent task
	 */
	async setTaskParent(context, { task, parent }) {
		const parentId = parent ? parent.uid : null
		// Only update the parent in case it differs from the current one.
		if (task.related !== parentId) {
			// Remove the task from the old parents subtask list
			const oldParent = context.getters.getTaskByUid(task.related)
			context.commit('deleteTaskFromParent', { task, parent: oldParent })
			// Link to new parent
			task.related = parentId
			// Add task to new parents subtask list
			if (parent) {
				parent.subTasks[task.uid] = task
				// If the parent is completed, we complete the task
				if (parent.completed) {
					await context.dispatch('setPercentComplete', { task, complete: 100 })
				}
			}
			// We have to send an update.
			await context.dispatch('updateTask', task)
		}
	},

	/**
	 * Sets the recurrence rule for a task
	 *
	 * @param {object} context The store context
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to update
	 * @param {object} data.recurrenceRule The recurrence rule data
	 */
	async setRecurrenceRule(context, { task, recurrenceRule }) {
		// Create base RecurValue with frequency and interval
		const recurrenceValue = RecurValue.fromData({
			freq: recurrenceRule.frequency,
			interval: recurrenceRule.interval || 1,
		})

		// Use setComponent() for by-parts (following Calendar app pattern)
		// Add BYDAY if provided (for weekly, monthly, yearly)
		if (recurrenceRule.byDay && recurrenceRule.byDay.length > 0) {
			recurrenceValue.setComponent('BYDAY', recurrenceRule.byDay)
		}

		// Add BYMONTH if provided (for yearly)
		if (recurrenceRule.byMonth && recurrenceRule.byMonth.length > 0) {
			recurrenceValue.setComponent('BYMONTH', recurrenceRule.byMonth)
		}

		// Add BYMONTHDAY if provided (for monthly, yearly)
		if (recurrenceRule.byMonthDay && recurrenceRule.byMonthDay.length > 0) {
			recurrenceValue.setComponent('BYMONTHDAY', recurrenceRule.byMonthDay)
		}

		// Add BYSETPOS if provided (for "on the first/last" options)
		if (recurrenceRule.bySetPosition !== null && recurrenceRule.bySetPosition !== undefined) {
			recurrenceValue.setComponent('BYSETPOS', [recurrenceRule.bySetPosition])
		}

		// Set end condition
		if (recurrenceRule.until) {
			recurrenceValue.until = DateTimeValue.fromJSDate(new Date(recurrenceRule.until), { zone: 'utc' })
		} else if (recurrenceRule.count) {
			recurrenceValue.count = recurrenceRule.count
		}

		// Convert RecurValue to ICAL.Recur
		const icalRecur = recurrenceValue.toICALJs()

		// Add or update the RRULE property on the vtodo
		task.vtodo.removeAllProperties('rrule')
		task.vtodo.updatePropertyWithValue('rrule', icalRecur)

		// Update the task model
		task._recurrenceRule = {
			recurrenceRuleValue: recurrenceValue,
			frequency: recurrenceRule.frequency,
			interval: recurrenceRule.interval || 1,
			count: recurrenceRule.count || null,
			until: recurrenceRule.until || null,
			byDay: recurrenceRule.byDay || [],
			byMonth: recurrenceRule.byMonth || [],
			byMonthDay: recurrenceRule.byMonthDay || [],
			bySetPosition: recurrenceRule.bySetPosition || null,
			isUnsupported: false,
		}
		task._hasMultipleRRules = false

		await context.dispatch('updateTask', task)
	},

	/**
	 * Removes the recurrence rule from a task
	 *
	 * @param {object} context The store context
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to update
	 */
	async removeRecurrenceRule(context, { task }) {
		// Remove the RRULE property from vtodo
		task.vtodo.removeAllProperties('rrule')

		// Reset the recurrence rule in the task model
		task._recurrenceRule = getDefaultRecurrenceRuleObject()
		task._hasMultipleRRules = false

		await context.dispatch('updateTask', task)
	},

	/**
	 * Handles completion of a recurring task by creating an exception instance with RECURRENCE-ID
	 * This is compatible with Thunderbird and other CalDAV clients
	 *
	 * @param {object} context The store context
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task that was completed
	 */
	async handleRecurringTaskCompletion(context, { task }) {
		// Only process if task is recurring
		if (!task.isRecurring || !task.recurrenceRule.recurrenceRuleValue) {
			return
		}

		try {
			// Get the instance date (the current due/start date)
			const instanceDate = task.due || task.start

			if (!instanceDate) {
				// Task has no date - just mark it complete without creating exception
				console.warn('Recurring task has no due/start date - cannot create exception or advance to next occurrence')
				context.commit('setComplete', { task, complete: 100 })
				context.dispatch('updateTask', task)
				return
			}

			// Get the calendar
			const calendar = task.calendar
			if (!calendar) {
				console.error('Cannot find calendar for task')
				return
			}

			// Create a new exception VTODO for this completed instance
			const comp = new ICAL.Component('vcalendar')
			comp.updatePropertyWithValue('prodid', '-//Nextcloud Tasks')
			comp.updatePropertyWithValue('version', '2.0')

			const vtodo = new ICAL.Component('vtodo')
			comp.addSubcomponent(vtodo)

			// Copy properties from master task
			vtodo.updatePropertyWithValue('uid', task.uid)
			vtodo.updatePropertyWithValue('summary', task.summary)

			if (task.description) {
				vtodo.updatePropertyWithValue('description', task.description)
			}
			if (task.location) {
				vtodo.updatePropertyWithValue('location', task.location)
			}
			if (task.url) {
				vtodo.updatePropertyWithValue('url', task.url)
			}
			if (task.priority) {
				vtodo.updatePropertyWithValue('priority', task.priority)
			}
			if (task.class) {
				vtodo.updatePropertyWithValue('class', task.class)
			}

			// Set completion properties
			vtodo.updatePropertyWithValue('status', 'COMPLETED')
			vtodo.updatePropertyWithValue('percent-complete', 100)
			const completedDate = ICAL.Time.now()
			vtodo.updatePropertyWithValue('completed', completedDate)

			// Set RECURRENCE-ID to mark this as an exception instance
			const recurrenceId = cloneTimeWithoutTimezone(instanceDate)
			vtodo.updatePropertyWithValue('recurrence-id', recurrenceId)

			// Set the original due/start date for this instance
			if (task.due) {
				vtodo.updatePropertyWithValue('due', cloneTimeWithoutTimezone(task.due, task.allDay))
			}
			if (task.start) {
				vtodo.updatePropertyWithValue('dtstart', cloneTimeWithoutTimezone(task.start, task.allDay))
			}

			// Set created and last-modified
			vtodo.updatePropertyWithValue('created', ICAL.Time.now())
			vtodo.updatePropertyWithValue('last-modified', ICAL.Time.now())
			vtodo.updatePropertyWithValue('dtstamp', ICAL.Time.now())

			// Create the exception task on the server
			const vData = comp.toString()
			await context.dispatch('appendTaskToCalendar', {
				calendar,
				taskData: vData,
			})

			// Reload the task to get fresh ETag after exception was created
			const freshTask = context.getters.getTaskByUri(task.uri)
			if (!freshTask) {
				console.error('Cannot find task after creating exception')
				return
			}

			// Now update the master task to show next occurrence
			if (!freshTask.recurrenceRule?.recurrenceRuleValue) {
				console.warn('Cannot advance recurring task: no recurrence rule value')
				return
			}

			// Convert RecurValue to ICAL.Recur to get the iterator
			const icalRecur = freshTask.recurrenceRule.recurrenceRuleValue.toICALJs()

			// Check if recurrence rule has a COUNT limit
			// When using COUNT, the iterator counts from startTime, which breaks when we
			// advance the task's dates. We need to handle COUNT by decrementing it.
			const hasCountLimit = icalRecur.count !== null && icalRecur.count > 0

			// For COUNT-limited rules, check if we've reached the limit
			if (hasCountLimit && icalRecur.count <= 1) {
				// This is the last occurrence - mark master task as completed
				freshTask.setComplete(100)
				freshTask.setCompleted(true)
				freshTask.setStatus('COMPLETED')
				await context.dispatch('updateTask', freshTask)
				return
			}

			// Create a floating time to avoid timezone lookup issues
			// Recurrence rules operate on local time (e.g., "repeat daily" = same local time each day)
			const startTime = cloneTimeWithoutTimezone(instanceDate)

			const iterator = icalRecur.iterator(startTime)

			// Get the first occurrence from the iterator
			// The iterator returns occurrences >= startTime
			let nextOccurrence = iterator.next()

			// Check if the first occurrence matches the current instance date
			// This happens when the instance date IS a valid occurrence of the rule
			// (e.g., task on Sunday with rule "every Sunday")
			// If it matches, we need to skip it and get the actual next occurrence
			// If it doesn't match, the instance date is NOT a valid occurrence
			// (e.g., task on Tuesday with rule "every Sunday"), and the first
			// result is already the next valid occurrence we want
			if (nextOccurrence
				&& nextOccurrence.year === startTime.year
				&& nextOccurrence.month === startTime.month
				&& nextOccurrence.day === startTime.day) {
				// Current date is a valid occurrence, skip to next
				nextOccurrence = iterator.next()
			}

			// For UNTIL rules, this correctly returns null when we've passed the end date
			// For COUNT rules, we ignore the iterator's count tracking since we handle it separately
			if (nextOccurrence) {
				// Build moment directly from floating time components to preserve local time
				// toJSDate() on floating times interprets values as UTC, causing timezone shift
				const nextMoment = moment({
					year: nextOccurrence.year,
					month: nextOccurrence.month - 1, // moment months are 0-indexed
					date: nextOccurrence.day,
					hour: nextOccurrence.hour,
					minute: nextOccurrence.minute,
					second: nextOccurrence.second,
				})

				// Calculate offset between start and due if both are set
				let startOffset = null
				if (freshTask.start && freshTask.due) {
					const currentStart = freshTask.startMoment
					const currentDue = freshTask.dueMoment
					if (currentStart.isValid() && currentDue.isValid()) {
						startOffset = currentDue.diff(currentStart)
					}
				}

				// Update the appropriate date field
				if (freshTask.due) {
					context.commit('setDue', {
						task: freshTask,
						due: nextMoment,
						allDay: freshTask.allDay,
					})
				} else if (freshTask.start) {
					// If only start date exists, update that
					context.commit('setStart', {
						task: freshTask,
						start: nextMoment,
						allDay: freshTask.allDay,
					})
				}

				// Update start date if both dates were set, maintaining the offset
				if (freshTask.due && startOffset !== null) {
					const nextStart = nextMoment.clone().subtract(startOffset, 'ms')
					context.commit('setStart', {
						task: freshTask,
						start: nextStart,
						allDay: freshTask.allDay,
					})
				}

				// Reset completion status on master task
				freshTask.setComplete(0)
				freshTask.setCompleted(false)
				freshTask.setStatus(null)

				// Decrement COUNT if the rule has a count limit
				// This ensures the count reflects remaining occurrences
				if (hasCountLimit) {
					const rruleProp = freshTask.vtodo.getFirstProperty('rrule')
					if (rruleProp) {
						const rruleValue = rruleProp.getFirstValue()
						rruleValue.count = rruleValue.count - 1
					}
				}

				// Save the updated master task
				await context.dispatch('updateTask', freshTask)
			} else {
				// No more occurrences - keep task completed
				// The exception will show as completed, master can be left as-is
			}
		} catch (error) {
			console.error('Error handling recurring task completion:', error)
			showError(t('tasks', 'Error processing recurring task'))
			// Roll back the optimistic completion.
			context.dispatch('setPercentComplete', { task, complete: 0 })
		}
	},

	/**
	 * Moves a task to a new calendar or parent task
	 *
	 * @param {object} context The store mutations
	 * @param {object} data Destructuring object
	 * @param {Task} data.task The task to move
	 * @param {Calendar} data.calendar The calendar to move the task to
	 * @param {Task} data.parent The new parent task
	 * @return {Task} The moved task
	 */
	async moveTask(context, { task, calendar, parent = null }) {
		// Don't try to move tasks from read-only calendars
		if (task.calendar.readOnly) {
			return task
		}
		// Don't move tasks with access class not PUBLIC from or to calendars shared with me
		if ((task.calendar.isSharedWithMe || calendar.isSharedWithMe) && task.class !== 'PUBLIC') {
			return
		}
		// Don't move if source and target calendar are the same.
		if (task.dav && task.calendar !== calendar) {
			const oldCalendar = task.calendar

			// Optimistically move the task in the store, so the UI updates
			// immediately. The move on the server is executed in the background,
			// a failure rolls the optimistic move back.
			context.commit('deleteTaskFromCalendar', task)
			context.commit('deleteTask', task)
			// Update the calendar of the task
			context.commit('setTaskCalendar', { task, calendar })
			// Remove the task from the calendar, add it to the new one
			context.commit('addTaskToCalendar', task)
			context.commit('appendTask', task)
			task.syncStatus = new SyncStatus('sync', t('tasks', 'Synchronizing to the server.'))

			// Move all subtasks first
			await Promise.all(Object.values(task.subTasks).map(async (subTask) => {
				await context.dispatch('moveTask', { task: subTask, calendar, parent: task })
			}))

			try {
				await task.dav.move(calendar.dav)
				task.syncStatus = new SyncStatus('success', t('tasks', 'Task successfully moved to new calendar.'))
			} catch (error) {
				logger.error('Could not move the task to the other calendar', { error })
				// Roll back the optimistic move
				context.commit('deleteTask', task)
				context.commit('deleteTaskFromCalendar', task)
				context.commit('setTaskCalendar', { task, calendar: oldCalendar })
				context.commit('addTaskToCalendar', task)
				context.commit('appendTask', task)
				task.syncStatus = new SyncStatus('error', t('tasks', 'Could not move the task.'))
				showError(t('tasks', 'An error occurred'))
			}
		}

		// Set the new parent
		await context.dispatch('setTaskParent', { task, parent })

		return task
	},
}

export default { state, getters, mutations, actions }
