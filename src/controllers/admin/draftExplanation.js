import { Question, Topic } from '../../models/index.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { notFound, QUESTION_POPULATE } from '../../services/questionService.js';
import { DailyLimitError, groqJson } from '../../services/groqService.js';
import { explanationPrompt, readExplanationReply } from '../../services/aiQuestionService.js';

const MODEL = 'openai/gpt-oss-120b';

// POST /api/v1/admin/questions/:id/draft-explanation  (Admin)
// Suggests an explanation, and a topic if there's none. Nothing is saved: the admin edits it,
// then saves with PATCH /admin/questions/:id.
export async function draftExplanation(req, res) {
  if (!env.groqApiKey) {
    throw new AppError(503, 'AI_NOT_CONFIGURED', 'AI drafting is not set up on this server');
  }

  const question = await Question.findById(req.params.id).populate(QUESTION_POPULATE);
  if (!question) throw notFound();

  const topics = question.topic
    ? []
    : await Topic.find({ subject: question.subject._id, is_active: true })
        .select('name')
        .sort({ name: 1 })
        .lean();

  let draft;
  try {
    const reply = await groqJson({
      model: MODEL,
      messages: explanationPrompt({
        examName: question.exam.name,
        subjectName: question.subject.name,
        question,
        topics,
      }),
      options: { reasoning_effort: 'medium', temperature: 0.3, max_completion_tokens: 4000 },
      retries: 1,
      timeoutMs: 45_000,
    });
    draft = readExplanationReply(reply.data, question, topics);
  } catch (err) {
    if (err instanceof DailyLimitError) {
      throw new AppError(
        503,
        'AI_LIMIT_REACHED',
        "The AI has reached today's limit. Try again tomorrow, or write the explanation yourself",
      );
    }
    // The admin never sees Groq's raw error
    console.error(`Draft explanation failed for question ${question._id}: ${err.message}`);
    throw new AppError(
      503,
      'AI_UNAVAILABLE',
      "The AI couldn't draft an explanation right now. Try again in a minute",
    );
  }

  const warning =
    draft.agrees_with_answer === false
      ? `The AI thinks the answer is ${draft.ai_answer}, not ${question.correct_option}. Check the answer before publishing.`
      : null;

  res.json({
    message: 'Draft ready. Check it, edit it if needed, then save.',
    data: { ...draft, warning },
  });
}
