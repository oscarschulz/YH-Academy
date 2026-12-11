import { useWebLanguage } from './webLanguage.js'
import { formatQuestionProgress } from './questionProgress.js'

export default function ApplicationQuestionProgress({ current, total }) {
  const { code } = useWebLanguage()
  const { question, progress } = formatQuestionProgress(code, current, total)
  return <><span>{question}</span><span>{progress}</span></>
}
