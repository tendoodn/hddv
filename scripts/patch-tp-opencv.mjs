#!/usr/bin/env node
// Reproducible CSP patch for the pinned OpenCV.js 4.12.0 single-file build.
//
// Upstream: @techstark/opencv-js@4.12.0-release.1 (git tag v4.12.0-release.1, dist/opencv.js).
// The upstream embind runtime builds four helpers with `new Function(...)`.
// /tp ships a strict CSP without 'unsafe-eval', so the stock file throws EvalError
// and OpenCV never starts. Each helper is replaced by a closure with the same
// behaviour (the code Emscripten emits with DYNAMIC_EXECUTION=0). The WASM
// binary and every OpenCV function are untouched.
//
// Usage: node scripts/patch-tp-opencv.mjs <upstream dist/opencv.js> [output]
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname} from 'node:path';

export const UPSTREAM_SHA256='bd0c3e6448043de04f6a64a12cb7b759f78c3ab8f7c35c9f2e0f71c88bb17103';
export const OUTPUT_PATH='docs/tp/vendor/opencv-4.12.0-csp1.js';

const sha256=b=>createHash('sha256').update(b).digest('hex');

const PATCHES=[
 {
  name:'createNamedFunction',
  from:'function createNamedFunction(name,body){name=makeLegalFunctionName(name);return new Function("body","return function "+name+"() {\\n"+\'    "use strict";\'+"    return body.apply(this, arguments);\\n"+"};\\n")(body)}',
  to:'function createNamedFunction(name,body){name=makeLegalFunctionName(name);var f=function(){"use strict";return body.apply(this,arguments)};try{Object.defineProperty(f,"name",{value:name})}catch(e){}return f}'
 },
 {
  name:'makeDynCaller',
  from:'function makeDynCaller(dynCall){var args=[];for(var i=1;i<signature.length;++i){args.push("a"+i)}var name="dynCall_"+signature+"_"+rawFunction;var body="return function "+name+"("+args.join(", ")+") {\\n";body+="    return dynCall(rawFunction"+(args.length?", ":"")+args.join(", ")+");\\n";body+="};\\n";return new Function("dynCall","rawFunction",body)(dynCall,rawFunction)}',
  to:'function makeDynCaller(dynCall){var n=signature.length-1;return function(){var a=[rawFunction];for(var i=0;i<n;++i)a.push(arguments[i]);return dynCall.apply(null,a)}}'
 },
 {
  name:'craftInvokerFunction',
  // Replaces everything after the shared prologue (argCount/needsDestructorStack/returns).
  from:'var returns=argTypes[0].name!=="void";var argsList="";var argsListWired="";for(var i=0;i<argCount-2;++i){argsList+=(i!==0?", ":"")+"arg"+i;argsListWired+=(i!==0?", ":"")+"arg"+i+"Wired"}var invokerFnBody="return function "+makeLegalFunctionName(humanName)+"("+argsList+") {\\n"+"if (arguments.length !== "+(argCount-2)+") {\\n"+"throwBindingError(\'function "+humanName+" called with \' + arguments.length + \' arguments, expected "+(argCount-2)+" args!\');\\n"+"}\\n";if(needsDestructorStack){invokerFnBody+="var destructors = [];\\n"}var dtorStack=needsDestructorStack?"destructors":"null";var args1=["throwBindingError","invoker","fn","runDestructors","retType","classParam"];var args2=[throwBindingError,cppInvokerFunc,cppTargetFunc,runDestructors,argTypes[0],argTypes[1]];if(isClassMethodFunc){invokerFnBody+="var thisWired = classParam.toWireType("+dtorStack+", this);\\n"}for(var i=0;i<argCount-2;++i){invokerFnBody+="var arg"+i+"Wired = argType"+i+".toWireType("+dtorStack+", arg"+i+"); // "+argTypes[i+2].name+"\\n";args1.push("argType"+i);args2.push(argTypes[i+2])}if(isClassMethodFunc){argsListWired="thisWired"+(argsListWired.length>0?", ":"")+argsListWired}invokerFnBody+=(returns?"var rv = ":"")+"invoker(fn"+(argsListWired.length>0?", ":"")+argsListWired+");\\n";if(needsDestructorStack){invokerFnBody+="runDestructors(destructors);\\n"}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var paramName=i===1?"thisWired":"arg"+(i-2)+"Wired";if(argTypes[i].destructorFunction!==null){invokerFnBody+=paramName+"_dtor("+paramName+"); // "+argTypes[i].name+"\\n";args1.push(paramName+"_dtor");args2.push(argTypes[i].destructorFunction)}}}if(returns){invokerFnBody+="var ret = retType.fromWireType(rv);\\n"+"return ret;\\n"}else{}invokerFnBody+="}\\n";args1.push(invokerFnBody);var invokerFunction=new_(Function,args1).apply(null,args2);return invokerFunction}',
  to:'var returns=argTypes[0].name!=="void";var expected=argCount-2;var invokerFunction=function(){if(arguments.length!==expected){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expected+" args!")}var destructors=needsDestructorStack?[]:null;var wired=[cppTargetFunc];var thisWired;if(isClassMethodFunc){thisWired=argTypes[1].toWireType(destructors,this);wired.push(thisWired)}var argsWired=new Array(expected);for(var i=0;i<expected;++i){argsWired[i]=argTypes[i+2].toWireType(destructors,arguments[i]);wired.push(argsWired[i])}var rv=cppInvokerFunc.apply(null,wired);if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var param=i===1?thisWired:argsWired[i-2];if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(param)}}}if(returns){return argTypes[0].fromWireType(rv)}};return createNamedFunction(humanName,invokerFunction)}'
 },
 {
  name:'__emval_get_method_caller',
  from:'var signatureName=retType.name+"_$"+types.slice(1).map(function(t){return t.name}).join("_")+"$";var params=["retType"];var args=[retType];var argsList="";for(var i=0;i<argCount-1;++i){argsList+=(i!==0?", ":"")+"arg"+i;params.push("argType"+i);args.push(types[1+i])}var functionName=makeLegalFunctionName("methodCaller_"+signatureName);var functionBody="return function "+functionName+"(handle, name, destructors, args) {\\n";var offset=0;for(var i=0;i<argCount-1;++i){functionBody+="    var arg"+i+" = argType"+i+".readValueFromPointer(args"+(offset?"+"+offset:"")+");\\n";offset+=types[i+1]["argPackAdvance"]}functionBody+="    var rv = handle[name]("+argsList+");\\n";for(var i=0;i<argCount-1;++i){if(types[i+1]["deleteObject"]){functionBody+="    argType"+i+".deleteObject(arg"+i+");\\n"}}if(!retType.isVoid){functionBody+="    return retType.toWireType(destructors, rv);\\n"}functionBody+="};\\n";params.push(functionBody);var invokerFunction=new_(Function,params).apply(null,args);return __emval_addMethodCaller(invokerFunction)}',
  to:'var n=argCount-1;var invokerFunction=function(handle,name,destructors,args){var offset=0,a=new Array(n);for(var i=0;i<n;++i){a[i]=types[1+i].readValueFromPointer(args+offset);offset+=types[i+1]["argPackAdvance"]}var rv=handle[name].apply(handle,a);for(var i=0;i<n;++i){if(types[i+1]["deleteObject"]){types[i+1].deleteObject(a[i])}}if(!retType.isVoid){return retType.toWireType(destructors,rv)}};return __emval_addMethodCaller(invokerFunction)}'
 },
 {
  // The WASM is embedded as a base64 data: URI. Decode it directly instead of
  // fetch(data:...), which a strict connect-src blocks (noisy CSP violation).
  name:'getBinaryPromise',
  from:'function getBinaryPromise(){if(!wasmBinary&&(ENVIRONMENT_IS_WEB||ENVIRONMENT_IS_WORKER)&&typeof fetch==="function"){',
  to:'function getBinaryPromise(){if(!wasmBinary&&(ENVIRONMENT_IS_WEB||ENVIRONMENT_IS_WORKER)&&typeof fetch==="function"&&!isDataURI(wasmBinaryFile)){'
 }
];

export function patchOpenCv(source){
 const actual=sha256(source);
 if(actual!==UPSTREAM_SHA256)throw Error('Upstream OpenCV.js checksum mismatch: '+actual);
 let text=source.toString('utf8');
 for(const p of PATCHES){
  const first=text.indexOf(p.from);
  if(first<0||text.indexOf(p.from,first+1)>=0)throw Error('Patch anchor not unique: '+p.name);
  text=text.slice(0,first)+p.to+text.slice(first+p.from.length);
 }
 if(/new Function|new_\(Function/.test(text))throw Error('Dynamic code generation still present');
 const banner='/* OpenCV.js 4.12.0 (@techstark/opencv-js 4.12.0-release.1, Apache-2.0). '+
  'Upstream sha256 '+UPSTREAM_SHA256+'. Patched by scripts/patch-tp-opencv.mjs: embind without eval for CSP. */\n';
 return Buffer.from(banner+text,'utf8');
}

if(import.meta.url===`file://${process.argv[1]}`){
 const [input,output=OUTPUT_PATH]=process.argv.slice(2);
 if(!input){console.error('Usage: node scripts/patch-tp-opencv.mjs <upstream opencv.js> [output]');process.exit(2)}
 const out=patchOpenCv(readFileSync(input));
 mkdirSync(dirname(output),{recursive:true});writeFileSync(output,out);
 console.log(output,out.length,'bytes sha256',sha256(out));
}
