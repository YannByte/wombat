import {enforce} from './policy.js';
import {runRequest,mount} from '@wombat/runtime';
import {localStorage,storagePlugin} from '@wombat/storage';
import {humanReviewPlugin,type HumanReviewService as Review} from '@wombat/evaluation';
export type {HumanReview} from '@wombat/evaluation';

function withReview<T>(invoke:(review:Review)=>T) {
  enforce('review.read',['read']);
  const storage=storagePlugin('evaluation',localStorage());
  return runRequest(undefined,async ctx=>{
    await mount(ctx,[storage,humanReviewPlugin]);
    return invoke(ctx.humanReview);
  });
}

export const reviewInput=(...args:Parameters<Review['reviewInput']>)=>
  withReview(review=>review.reviewInput(...args));
export const saveHumanReview=(...args:Parameters<Review['saveHumanReview']>)=>
  withReview(review=>{
    enforce('review.save',['asset']);
    return review.saveHumanReview(...args);
  });
