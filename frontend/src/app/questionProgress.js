export const questionTemplate = 'Question {current}'
export const progressTemplate = '{current} of {total}'
export function formatQuestionProgress(_language, current, total) {
  return { question: 'Question ' + current, progress: current + ' of ' + total }
}
