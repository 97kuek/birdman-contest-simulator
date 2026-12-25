# node analysis/trainer-phugoid.js path/to/2025_Tatsumi.csv --csv | Rscript analysis/plot-trainer-phugoid.R
data <- read.csv(file("stdin"))
png("docs/trainer-phugoid.png",width=1520,height=1050,res=148,bg="white")
par(mfrow=c(3,2),mar=c(1.55,3.3,2.4,1.1),oma=c(2,.6,4,1),
    family=if(Sys.info()[["sysname"]]=="Darwin") "Hiragino Sans" else "sans",
    las=1,fg="#183143",col.axis="#516878",cex.axis=.88,mgp=c(1.5,.4,0))
cols <- c("#132d46","#ce4f23","#147c79")
panel <- function(k,label,limits,ticks,names,heading) {
  plot(0,0,type="n",xlim=c(0,15),ylim=limits,xaxs="i",yaxs="i",axes=FALSE,xlab="",ylab="")
  rect(5,limits[1],15,limits[2],col="#f0f5f8",border=NA)
  at <- c(0,3,5,7,9,11,13,15)
  abline(v=at,h=ticks,col="#dce5ea")
  axis(1,at,tick=FALSE)
  axis(2,ticks,tick=FALSE)
  if(k=="pitch") abline(h=0,col="#a4b4bf")
  title(main=label,adj=0,cex.main=.98,line=.52)
  if(k=="pitch") mtext(heading,side=3,line=2.55,adj=0,cex=1,font=2)
  for(i in c(2,3,1)) {
    d <- data[data$name==names[i],]
    lines(d$t,d[[k]],col=cols[i],lwd=c(2.9,2.5,2.5)[i],lty=c(1,1,5)[i])
  }
}
for(k in c("pitch","speed","height")) {
  spec <- switch(k,
    pitch=list("ピッチ角  (°)",c(-16,12),seq(-15,10,5)),
    speed=list("ピトー対気速度  (m/s)",c(7,15),seq(8,14,2)),
    height=list("高度計の指示  (m)",c(0,12),seq(0,12,3)))
  panel(k,spec[[1]],spec[[2]],spec[[3]],c("log","ryukai","ryukaiFree"),"竜海モデル")
  panel(k,spec[[1]],spec[[2]],spec[[3]],c("log","custom","feedback"),"設計機    10.5 m/s")
}
par(fig=c(0,1,0,1),mar=rep(0,4),oma=rep(0,4),new=TRUE)
plot.new()
legend("top",c("竜海の実測","無操作","引き起こし ＋ 体重移動の制御"),col=cols,lty=c(1,1,5),lwd=2.9,
       horiz=TRUE,bty="n",cex=1.12)
text(.5,-.006,"離台からの時間  (秒)      ／      網掛けは振れ幅の比較区間",cex=1)
invisible(dev.off())
