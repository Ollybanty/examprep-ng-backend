// to be handled by: Taiwo Ganiyu
import { notImplemented } from '../../utils/notImplemented.js';
import mongoose from 'mongoose';
import {Exam, Subject, Topic, Question} from "../../models/index.js";
//import {AppError} from "../../utils/AppError.js"
// GET /api/v1/admin/questions/:id
// Access: Admin
//
// Task: Get one question with its version history.
//
// Rules:
//   - Include QuestionVersion records for this question, newest first.
//
// Spec: Brief: question versions
export async function getAdminQuestion(req, res){
    const {id} = req.params;
    
    const question = await Question.findById(id)
    .populate("exam", "name code")
    .populate("subject", "name code")
    .populate("topic", "name slug");

      return res.status(200).json({
        success: true,
        message: "Question retrieved successfully",
        data: question
      });
    } 
